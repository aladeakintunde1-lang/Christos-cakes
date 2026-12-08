
import { Order, GalleryImage, OwnerProfile, Invoice, InvoiceItem, InvoiceStatus } from '../types';
import { supabase } from './supabase';
import { syncAutomationUpdate } from '../services/automation';
import { 
  BANK_DETAILS, 
  PICKUP_ADDRESS, 
  SHOP_POSTCODE, 
  INSTAGRAM_URL,
  LOGO_URL,
  PASTRIES 
} from '../constants';

const ORDERS_KEY = 'sweettrack_orders';
const GALLERY_KEY = 'sweettrack_gallery';
const SETTINGS_KEY = 'sweettrack_settings';
const PASTRIES_KEY = 'sweettrack_pastries';
export const OWNER_SETTINGS_KEY = 'sweettrack_owner_settings';

let memoryOrdersCache: Order[] | null = null;
let memoryInvoicesCache: Invoice[] | null = null;
const localPriceOverrides: Record<string, { totalPrice: number; deliveryFee: number }> = {};

const normalizeOrderRecord = (raw: any): Order => {
  if (!raw || typeof raw !== 'object') return raw;
  const totalRaw = raw.totalPrice ?? raw.totalprice;
  const feeRaw = raw.deliveryFee ?? raw.deliveryfee;
  return {
    ...raw,
    orderNumber: raw.orderNumber ?? raw.ordernumber,
    customerName: raw.customerName ?? raw.customername ?? '',
    fulfillmentType: raw.fulfillmentType ?? raw.fulfillmenttype ?? 'Collection',
    category: raw.category ?? 'Cake',
    deliveryFee: feeRaw !== undefined && feeRaw !== null ? Number(feeRaw) || 0 : 0,
    deliveryDate: raw.deliveryDate ?? raw.deliverydate ?? '',
    deliveryTimeSlot: raw.deliveryTimeSlot ?? raw.deliverytimeslot ?? '',
    messageOnCake: raw.messageOnCake ?? raw.messageoncake,
    numberOfTiers: raw.numberOfTiers ?? raw.numberoftiers,
    tierArrangement: raw.tierArrangement ?? raw.tierarrangement,
    inspirationImage: raw.inspirationImage ?? raw.inspirationimage,
    inspirationLink: raw.inspirationLink ?? raw.inspirationlink,
    totalPrice: totalRaw !== undefined && totalRaw !== null ? Number(totalRaw) || 0 : undefined,
    createdAt: raw.createdAt ?? raw.createdat ?? new Date().toISOString(),
    feedbackRating: raw.feedbackRating ?? raw.feedbackrating,
    feedbackComment: raw.feedbackComment ?? raw.feedbackcomment,
    feedbackCreatedAt: raw.feedbackCreatedAt ?? raw.feedbackcreatedat
  };
};

const persistOrders = (orders: Order[]) => {
  memoryOrdersCache = orders;
  try {
    localStorage.setItem(ORDERS_KEY, JSON.stringify(orders));
  } catch (error) {
    console.warn('localStorage quota reached saving full orders; stripping heavy images from local cache copy:', error);
    try {
      const compact = orders.map(o =>
        o.inspirationImage && o.inspirationImage.length > 50000
          ? { ...o, inspirationImage: undefined }
          : o
      );
      localStorage.setItem(ORDERS_KEY, JSON.stringify(compact));
    } catch (innerErr) {
      console.warn('Orders kept in memory fallback only:', innerErr);
    }
  }
};

export const DEFAULT_OWNER_PROFILE: OwnerProfile = {
  adminEmail: 'aladeakintunde1@gmail.com',
  adminWhatsAppNumber: '+447393150048',
  businessName: 'Christos Cakes & Events',
  shopPostcode: SHOP_POSTCODE || 'TA21 9RH',
  pickupAddress: PICKUP_ADDRESS || '7 Singh street, Wellington, TA21 9RH',
  instagramUrl: INSTAGRAM_URL || 'https://www.instagram.com/Christoscakes_events/',
  bankName: BANK_DETAILS?.bankName || 'Monzo',
  sortCode: BANK_DETAILS?.sortCode || '04-00-03',
  accountNumber: BANK_DETAILS?.accountNumber || '90709406',
  accountName: BANK_DETAILS?.accountName || 'Christianah Alade',
  reference: BANK_DETAILS?.reference || 'your name only please'
};


// Helper to sync local storage with Supabase
export const syncWithSupabase = async () => {
  // Sync Pastries
  try {
    const { data: pastries, error } = await supabase.from('pastries').select('*').order('order', { ascending: true });
    if (error) throw error;
    if (pastries && pastries.length > 0) {
      localStorage.setItem(PASTRIES_KEY, JSON.stringify(pastries));
    }
  } catch (error) {
    console.error('Failed to sync pastries:', error);
  }

  // Sync Orders
  let syncedOrders: Order[] | null = null;
  try {
    const { data: remoteOrders, error } = await supabase.from('orders').select('*');
    if (error) throw error;
    if (remoteOrders) {
      const localOrders = getOrders();
      const normalizedRemote = remoteOrders.map(normalizeOrderRecord);

      // Find orders that are local only (exist locally but not in remote Supabase yet)
      const localOnlyOrders = localOrders.filter(
        local => !normalizedRemote.some(remote => remote.id === local.id)
      );

      // Attempt to background-sync local-only orders back to Supabase
      for (const localOrder of localOnlyOrders) {
        try {
          const { error: insertError } = await supabase.from('orders').insert([localOrder]);
          if (!insertError) {
            console.log(`Successfully back-synced order ${localOrder.id} to Supabase`);
          } else {
            // If it failed because of a schema mismatch with the 'distance' value, retry without distance
            if (insertError.message?.includes('column') || insertError.code === '42703') {
              const { distance, ...orderWithoutDistance } = localOrder;
              await supabase.from('orders').insert([orderWithoutDistance]);
            } else {
              console.warn(`Failed to back-sync order ${localOrder.id}:`, insertError.message);
            }
          }
        } catch (syncErr) {
          console.error(`Error syncing order ${localOrder.id} to Supabase:`, syncErr);
        }
      }

      // Merge remote orders with local price overrides & local-only submissions so prices are never wiped
      const mergedOrders = normalizedRemote.map(remote => {
        const localMatch = localOrders.find(l => l.id === remote.id);
        const override = localPriceOverrides[remote.id];
        if (override) {
          return {
            ...remote,
            totalPrice: override.totalPrice,
            deliveryFee: override.deliveryFee
          };
        }
        if (localMatch && Number(remote.totalPrice || 0) === 0 && Number(localMatch.totalPrice || 0) > 0) {
          return {
            ...remote,
            totalPrice: localMatch.totalPrice,
            deliveryFee: localMatch.deliveryFee ?? remote.deliveryFee
          };
        }
        return remote;
      });

      localOnlyOrders.forEach(local => {
        if (!mergedOrders.some(m => m.id === local.id)) {
          mergedOrders.push(local);
        }
      });

      persistOrders(mergedOrders);
      syncedOrders = mergedOrders;
    }
  } catch (error) {
    console.error('Failed to sync orders:', error);
  }

  // Sync Gallery
  try {
    const { data: gallery, error } = await supabase.from('gallery').select('*');
    if (error) throw error;
    if (gallery) {
      try {
        localStorage.setItem(GALLERY_KEY, JSON.stringify(gallery));
      } catch (e) {
        console.warn('Gallery LS full', e);
      }
    }
  } catch (error) {
    console.error('Failed to sync gallery:', error);
  }

  // Sync Settings
  try {
    const { data: settings, error } = await supabase.from('settings').select('*').maybeSingle();
    if (error) throw error;
    if (settings) {
      if (settings.logoUrl) localStorage.setItem(SETTINGS_KEY, settings.logoUrl);
      const prev = getOwnerSettings();
      const updated: OwnerProfile = {
        adminEmail: settings.adminemail || settings.adminEmail || prev.adminEmail,
        adminWhatsAppNumber: settings.adminWhatsAppNumber || settings.adminwhatsappnumber || prev.adminWhatsAppNumber,
        businessName: settings.businessname || settings.businessName || prev.businessName,
        shopPostcode: settings.shoppostcode || settings.shopPostcode || prev.shopPostcode,
        pickupAddress: settings.pickupaddress || settings.pickupAddress || prev.pickupAddress,
        instagramUrl: settings.instagramurl || settings.instagramUrl || prev.instagramUrl,
        bankName: settings.bankname || settings.bankName || prev.bankName,
        sortCode: settings.sortcode || settings.sortCode || prev.sortCode,
        accountNumber: settings.accountnumber || settings.accountNumber || prev.accountNumber,
        accountName: settings.accountname || settings.accountName || prev.accountName,
        reference: settings.reference || prev.reference,
      };
      localStorage.setItem(OWNER_SETTINGS_KEY, JSON.stringify(updated));
    }
  } catch (error) {
    console.error('Failed to sync settings:', error);
  }

  return syncedOrders || getOrders();
};

export const getOrders = (): Order[] => {
  if (memoryOrdersCache) {
    return memoryOrdersCache;
  }
  try {
    const data = localStorage.getItem(ORDERS_KEY);
    if (!data) return [];
    const parsed = JSON.parse(data);
    if (!Array.isArray(parsed)) return [];
    const normalized = parsed.map(normalizeOrderRecord);
    memoryOrdersCache = normalized;
    return normalized;
  } catch (error) {
    console.error('Failed to read orders from localStorage:', error);
    return [];
  }
};

export const saveOrder = async (order: Order) => {
  // Ensure unique order number and status are assigned
  if (!order.orderNumber) {
    order.orderNumber = 'ORD-' + Math.floor(100000 + Math.random() * 900000);
  }
  if (!order.status) {
    order.status = 'New Order';
  }

  // Try to save locally first
  const orders = [...getOrders(), order];
  persistOrders(orders);
  
  // Save to Supabase
  try {
    const { error } = await supabase.from('orders').insert([order]);
    if (error) {
      console.error('Supabase insert error:', error);
      
      // Handle missing column or other schema issues (e.g. 'distance' column missing)
      if (error.message?.includes('column') || error.code === '42703') {
        console.warn('Schema mismatch detected. Retrying without distance field...');
        const { distance, ...orderWithoutDistance } = order;
        const { error: retryError } = await supabase.from('orders').insert([orderWithoutDistance]);
        if (!retryError) return { success: true, note: 'Saved without distance info due to schema mismatch' };
      }

      // If it's a size issue or similar, try saving without the large image
      if (order.inspirationImage) {
        console.warn('Retrying save without inspiration image...');
        const { inspirationImage, ...orderWithoutImage } = order;
        const { error: retryError } = await supabase.from('orders').insert([orderWithoutImage]);
        if (retryError) {
          console.error('Supabase retry insert error:', retryError);
          throw retryError;
        }
        return { success: true, note: 'Saved without image due to size' };
      }
      
      throw error;
    }
    // Automatically synchronize new order to Make.com
    syncAutomationUpdate({
      event: 'order.created',
      type: 'NEW_ORDER',
      order
    }).catch(err => console.warn('Make.com auto-sync failed for new order:', err));

    return { success: true };
  } catch (error) {
    console.warn('Supabase saveOrder error (falling back to local storage):', error);
    // Still trigger automation sync even if offline/local-only fallback
    syncAutomationUpdate({
      event: 'order.created',
      type: 'NEW_ORDER',
      order,
      extra: { offlineMode: true }
    }).catch(err => console.warn('Make.com auto-sync failed for offline order:', err));

    return { success: true, localOnly: true, error };
  }
};

export const updateOrderStatus = async (orderId: string, status: Order['status']) => {
  const orders = [...getOrders()];
  const index = orders.findIndex(o => o.id === orderId);
  if (index !== -1) {
    const previousStatus = orders[index].status;
    orders[index] = { ...orders[index], status };
    persistOrders(orders);
    
    try {
      await supabase.from('orders').update({ status }).eq('id', orderId);
    } catch (error) {
      console.error('Supabase updateOrderStatus error:', error);
    }

    // Automatically synchronize status update to Make.com
    syncAutomationUpdate({
      event: 'order.status_updated',
      type: 'STATUS_UPDATED',
      orderId,
      order: orders[index],
      previousStatus
    }).catch(err => console.warn('Make.com auto-sync failed for status update:', err));
  }
};

export const updateOrderPrice = async (orderId: string, totalPrice: number, deliveryFee: number) => {
  const safeTotal = Number((Number(totalPrice) || 0).toFixed(2));
  const safeFee = Number((Number(deliveryFee) || 0).toFixed(2));
  localPriceOverrides[orderId] = { totalPrice: safeTotal, deliveryFee: safeFee };

  const orders = [...getOrders()];
  const index = orders.findIndex(o => o.id === orderId);
  if (index !== -1) {
    orders[index] = {
      ...orders[index],
      totalPrice: safeTotal,
      deliveryFee: safeFee
    };
    persistOrders(orders);
    
    try {
      const { error } = await supabase
        .from('orders')
        .update({ totalPrice: safeTotal, deliveryFee: safeFee })
        .eq('id', orderId);
      if (error) {
        await supabase
          .from('orders')
          .update({ totalprice: safeTotal, deliveryfee: safeFee } as any)
          .eq('id', orderId);
      }
    } catch (error) {
      console.error('Supabase updateOrderPrice error:', error);
    }

    // Automatically synchronize quote/price update to Make.com
    syncAutomationUpdate({
      event: 'order.quote_updated',
      type: 'QUOTE_UPDATED',
      orderId,
      order: orders[index],
      extra: { totalPrice: safeTotal, deliveryFee: safeFee }
    }).catch(err => console.warn('Make.com auto-sync failed for price update:', err));
  }
};

export const updateOrderFeedback = async (
  orderId: string,
  feedbackRating: number,
  feedbackComment: string
) => {
  const orders = getOrders();
  const index = orders.findIndex(o => o.id === orderId);
  const feedbackCreatedAt = new Date().toISOString();
  
  if (index !== -1) {
    orders[index].feedbackRating = feedbackRating;
    orders[index].feedbackComment = feedbackComment;
    orders[index].feedbackCreatedAt = feedbackCreatedAt;
    
    try {
      localStorage.setItem(ORDERS_KEY, JSON.stringify(orders));
    } catch (error) {
      console.warn('Failed to save feedback to localStorage:', error);
    }
    
    try {
      const { error } = await supabase
        .from('orders')
        .update({
          feedbackRating,
          feedbackComment,
          feedbackCreatedAt
        })
        .eq('id', orderId);
      if (error) {
        console.warn('Supabase feedback update failed (safely falls back to local storage):', error.message);
      }
    } catch (error) {
      console.error('Supabase updateOrderFeedback error:', error);
    }

    // Automatically synchronize client review/feedback to Make.com
    syncAutomationUpdate({
      event: 'feedback.submitted',
      type: 'NEW_FEEDBACK',
      orderId,
      order: orders[index],
      extra: { feedbackRating, feedbackComment, feedbackCreatedAt }
    }).catch(err => console.warn('Make.com auto-sync failed for feedback:', err));
  }
};

export const updateOrderDetails = async (orderId: string, updates: Partial<Order>) => {
  const orders = [...getOrders()];
  const index = orders.findIndex(o => o.id === orderId);
  if (index !== -1) {
    orders[index] = { ...orders[index], ...updates };
    persistOrders(orders);
    
    try {
      await supabase.from('orders').update(updates).eq('id', orderId);
    } catch (e) {
      console.error('Supabase updateOrderDetails error:', e);
    }

    // Automatically synchronize any arbitrary order update to Make.com
    syncAutomationUpdate({
      event: 'order.updated',
      type: 'ORDER_UPDATED',
      orderId,
      order: orders[index],
      extra: updates
    }).catch(err => console.warn('Make.com auto-sync failed for order details:', err));
  }
};

export const deleteOrder = async (orderId: string) => {
  const orders = getOrders();
  const filtered = orders.filter(o => o.id !== orderId);
  delete localPriceOverrides[orderId];
  persistOrders(filtered);
  
  try {
    await supabase.from('orders').delete().eq('id', orderId);
  } catch (error) {
    console.error('Supabase deleteOrder error:', error);
  }
};

// Gallery Methods
export const getGalleryImages = (): GalleryImage[] => {
  try {
    const data = localStorage.getItem(GALLERY_KEY);
    if (!data) return [];
    const parsed = JSON.parse(data);
    return Array.isArray(parsed) ? parsed : [];
  } catch (error) {
    console.error('Failed to read gallery from localStorage:', error);
    return [];
  }
};

export const addGalleryImage = async (image: GalleryImage) => {
  const images = getGalleryImages();
  images.unshift(image); // Add to beginning
  localStorage.setItem(GALLERY_KEY, JSON.stringify(images));
  
  try {
    await supabase.from('gallery').insert([image]);
  } catch (error) {
    console.error('Supabase addGalleryImage error:', error);
  }
};

export const deleteGalleryImage = async (id: string) => {
  const images = getGalleryImages();
  const filtered = images.filter(img => img.id !== id);
  localStorage.setItem(GALLERY_KEY, JSON.stringify(filtered));
  
  try {
    await supabase.from('gallery').delete().eq('id', id);
  } catch (error) {
    console.error('Supabase deleteGalleryImage error:', error);
  }
};

// Settings Methods
export const getSettings = () => {
  return {
    logoUrl: getLogoUrl()
  };
};

export const getLogoUrl = (): string | null => {
  try {
    const stored = localStorage.getItem(SETTINGS_KEY);
    if (!stored || stored.includes('picsum.photos')) return null;
    return stored;
  } catch (e) {
    return null;
  }
};

export const saveLogoUrl = async (url: string) => {
  try {
    localStorage.setItem(SETTINGS_KEY, url);
  } catch (e) {
    console.warn('Failed to save logo to localStorage:', e);
  }
  
  try {
    // Upsert settings (assuming a single record with id 1)
    await supabase.from('settings').upsert({ id: 1, logoUrl: url });
  } catch (error) {
    console.error('Supabase saveLogoUrl error:', error);
  }
};

export const getOwnerSettings = (): OwnerProfile => {
  try {
    const raw = localStorage.getItem(OWNER_SETTINGS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      return { ...DEFAULT_OWNER_PROFILE, ...parsed };
    }
  } catch (e) {
    console.warn('Failed to parse owner settings from localStorage:', e);
  }
  return { ...DEFAULT_OWNER_PROFILE };
};

export const saveOwnerSettings = async (
  profileUpdate: Partial<OwnerProfile>
): Promise<{ success: boolean; error?: any }> => {
  const current = getOwnerSettings();
  const merged: OwnerProfile = { ...current, ...profileUpdate };
  
  try {
    localStorage.setItem(OWNER_SETTINGS_KEY, JSON.stringify(merged));
    window.dispatchEvent(new Event('owner_settings_updated'));
  } catch (e) {
    console.warn('Failed to save owner settings locally:', e);
  }

  try {
    const updatePayload: Record<string, any> = {};
    if (profileUpdate.adminWhatsAppNumber !== undefined) updatePayload.adminWhatsAppNumber = profileUpdate.adminWhatsAppNumber;
    if (profileUpdate.adminEmail !== undefined) updatePayload.adminemail = profileUpdate.adminEmail;
    if (profileUpdate.businessName !== undefined) updatePayload.businessname = profileUpdate.businessName;
    if (profileUpdate.shopPostcode !== undefined) updatePayload.shoppostcode = profileUpdate.shopPostcode;
    if (profileUpdate.pickupAddress !== undefined) updatePayload.pickupaddress = profileUpdate.pickupAddress;
    if (profileUpdate.instagramUrl !== undefined) updatePayload.instagramurl = profileUpdate.instagramUrl;
    if (profileUpdate.bankName !== undefined) updatePayload.bankname = profileUpdate.bankName;
    if (profileUpdate.sortCode !== undefined) updatePayload.sortcode = profileUpdate.sortCode;
    if (profileUpdate.accountNumber !== undefined) updatePayload.accountnumber = profileUpdate.accountNumber;
    if (profileUpdate.accountName !== undefined) updatePayload.accountname = profileUpdate.accountName;
    if (profileUpdate.reference !== undefined) updatePayload.reference = profileUpdate.reference;

    if (Object.keys(updatePayload).length > 0) {
      const { error } = await supabase.from('settings').update(updatePayload).eq('id', 1);
      if (error) {
        console.warn('Supabase settings direct update failed, trying upsert:', error.message);
        await supabase.from('settings').upsert({ id: 1, ...updatePayload });
      }
    }
    return { success: true };
  } catch (error) {
    console.error('Failed to save owner settings to Supabase:', error);
    return { success: false, error };
  }
};


// Pastry Methods
export const getStoredPastries = () => {
  const data = localStorage.getItem(PASTRIES_KEY);
  return data ? JSON.parse(data) : null;
};

export const seedPastries = async (pastries: any[]) => {
  try {
    // Check if pastries already exist
    const { data: existing } = await supabase.from('pastries').select('id');
    if (!existing || existing.length === 0) {
      const { error } = await supabase.from('pastries').insert(
        pastries.map((p, index) => ({ ...p, order: index }))
      );
      if (error) throw error;
      console.log('Pastries seeded to Supabase');
    }
  } catch (error) {
    console.error('Failed to seed pastries:', error);
  }
};

// ==========================================
// INVOICING SUITE (CRUD & AUTOMATION)
// ==========================================
export const INVOICES_KEY = 'sweettrack_invoices';

const persistInvoices = (invoices: Invoice[]) => {
  memoryInvoicesCache = invoices;
  try {
    localStorage.setItem(INVOICES_KEY, JSON.stringify(invoices));
  } catch (e) {
    console.warn('Failed to persist invoices to localStorage (kept in memory cache):', e);
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event('invoices_updated'));
  }
};

export const getInvoices = (): Invoice[] => {
  if (memoryInvoicesCache) {
    return memoryInvoicesCache;
  }
  try {
    const data = localStorage.getItem(INVOICES_KEY);
    const parsed = data ? JSON.parse(data) : [];
    const list = Array.isArray(parsed) ? parsed : [];
    memoryInvoicesCache = list;
    return list;
  } catch (e) {
    console.error('Failed to parse invoices:', e);
    return [];
  }
};

export const getInvoiceById = (id: string): Invoice | undefined => {
  return getInvoices().find(inv => inv.id === id || inv.invoiceNumber === id);
};

export const getInvoiceByOrderId = (orderId: string): Invoice | undefined => {
  return getInvoices().find(inv => inv.orderId === orderId);
};

export const generateInvoiceNumber = (): string => {
  const currentYear = new Date().getFullYear();
  const invoices = getInvoices();
  const yearInvoices = invoices.filter(inv => inv.invoiceNumber && inv.invoiceNumber.startsWith(`INV-${currentYear}`));
  let nextSeq = yearInvoices.length + 1;
  let candidate = `INV-${currentYear}-${String(nextSeq).padStart(3, '0')}`;
  while (invoices.some(inv => inv.invoiceNumber === candidate)) {
    nextSeq += 1;
    candidate = `INV-${currentYear}-${String(nextSeq).padStart(3, '0')}`;
  }
  return candidate;
};

export const buildInvoiceItemsFromOrder = (order: Order): InvoiceItem[] => {
  const items: InvoiceItem[] = [];
  const storedPastries = getStoredPastries() || PASTRIES;
  const rawTotal = Number(order.totalPrice ?? (order as any).totalprice ?? 0) || 0;
  const rawFee = Number(order.deliveryFee ?? (order as any).deliveryfee ?? 0) || 0;
  const baseOrderPrice = Math.max(0, Number((rawTotal - rawFee).toFixed(2)));

  const normalizedCategory = String(order.category || 'Cake').toLowerCase().trim();
  const hasCakeSpecs = Boolean(order.flavor || order.size || order.numberOfTiers || order.messageOnCake);
  const includesCake =
    normalizedCategory === 'cake' ||
    normalizedCategory === 'both' ||
    normalizedCategory.includes('cake') ||
    (!normalizedCategory && hasCakeSpecs);

  const pastryLines = (order.pastries || []).map((p: any, idx: number) => {
    const def = storedPastries.find((pd: any) => pd.id === p.id);
    const qty = Math.max(0, Number(p.quantity) || 0);
    const isCustomMode =
      p.orderMode === 'custom' ||
      (typeof p.name === 'string' && p.name.includes('Custom Snack Qty'));

    let total = 0;
    let unitPrice = 0;
    let hasExplicitPrice = false;

    if (typeof p.totalPrice === 'number' && p.totalPrice > 0) {
      total = Number(p.totalPrice.toFixed(2));
      unitPrice = qty > 0 ? Number((total / qty).toFixed(4)) : total;
      hasExplicitPrice = true;
    } else if (typeof p.unitPrice === 'number' && p.unitPrice > 0) {
      unitPrice = Number(p.unitPrice.toFixed(4));
      total = Number((unitPrice * qty).toFixed(2));
      hasExplicitPrice = true;
    } else if (!p.isCustomPrice && p.totalPrice === undefined && def && Number((def as any).price || 0) > 0) {
      const catalogPrice = Number((def as any).price || 0);
      const packMatch = typeof (def as any).name === 'string'
        ? ((def as any).name.match(/Pack of (\d+)/i) || (def as any).name.match(/(\d+)\s*pcs/i))
        : null;
      const packSize = packMatch ? parseInt(packMatch[1], 10) : 0;
      const perUnit = isCustomMode && packSize > 0 ? catalogPrice / packSize : catalogPrice;
      unitPrice = Number(perUnit.toFixed(4));
      total = Number((perUnit * qty).toFixed(2));
      hasExplicitPrice = total > 0;
    }

    return {
      idx,
      name: p.name || (def as any)?.name || 'Artisanal Pastry',
      qty,
      unitPrice,
      total,
      hasExplicitPrice
    };
  });

  // If this is a Pastries-only order and order.totalPrice has an inserted base price,
  // distribute unpriced or order-level-priced snack items proportionally and compute price / quantity.
  if (normalizedCategory === 'pastries' && pastryLines.length > 0 && baseOrderPrice > 0) {
    const resolvedSum = pastryLines.reduce((sum, l) => sum + l.total, 0);
    const unpricedLines = pastryLines.filter(l => !l.hasExplicitPrice && (l.qty > 0 || pastryLines.length === 1));

    const distributeProportionally = (targets: typeof pastryLines, amountToDistribute: number) => {
      if (targets.length === 0 || amountToDistribute <= 0) return;
      const totalQty = targets.reduce((sum, l) => sum + (l.qty > 0 ? l.qty : 1), 0);
      let allocated = 0;

      targets.forEach((line, i) => {
        const isLast = i === targets.length - 1;
        const weight = (line.qty > 0 ? line.qty : 1) / (totalQty || 1);
        const share = isLast
          ? Number(Math.max(0, amountToDistribute - allocated).toFixed(2))
          : Number((amountToDistribute * weight).toFixed(2));
        allocated = Number((allocated + share).toFixed(2));
        line.total = share;
        line.unitPrice = line.qty > 0 ? Number((share / line.qty).toFixed(4)) : share;
        line.hasExplicitPrice = true;
      });
    };

    if (resolvedSum === 0) {
      distributeProportionally(pastryLines, baseOrderPrice);
    } else if (unpricedLines.length > 0 && baseOrderPrice > resolvedSum) {
      distributeProportionally(unpricedLines, Number((baseOrderPrice - resolvedSum).toFixed(2)));
    } else if (unpricedLines.length === 0 && Math.abs(baseOrderPrice - resolvedSum) > 0.01) {
      distributeProportionally(pastryLines, baseOrderPrice);
    }
  }

  // Cake line item
  if (includesCake) {
    const cakeDesc = [
      'Bespoke Luxury Cake',
      order.flavor ? `Flavor: ${order.flavor}` : '',
      order.size ? `Size: ${order.size}` : '',
      order.numberOfTiers ? `${order.numberOfTiers} Tier(s)` : '',
      order.messageOnCake ? `Calligraphy: "${order.messageOnCake}"` : ''
    ].filter(Boolean).join(' · ');

    const pastryTotal = pastryLines.reduce((sum, p) => sum + p.total, 0);
    const cakePrice = Math.max(0, Number((baseOrderPrice - pastryTotal).toFixed(2)));

    items.push({
      id: 'item_cake_' + Date.now(),
      description: cakeDesc || 'Artisanal Bespoke Celebration Cake',
      quantity: 1,
      unitPrice: cakePrice,
      total: cakePrice
    });
  }

  // Pastry items
  if (pastryLines.length > 0) {
    pastryLines.forEach((p, idx) => {
      if (p.qty > 0 || p.total > 0) {
        const safeQty = p.qty || 1;
        const safeTotal = Number((p.total || 0).toFixed(2));
        const safeUnit = safeTotal > 0 ? Number((safeTotal / safeQty).toFixed(4)) : p.unitPrice;
        items.push({
          id: `item_pastry_${idx}_${Date.now()}`,
          description: `Handmade Luxury Pastries: ${p.name}`,
          quantity: safeQty,
          unitPrice: safeUnit,
          total: safeTotal
        });
      }
    });
  }

  // Ultimate fallback if neither cake nor pastry matched
  if (items.length === 0) {
    items.push({
      id: 'item_commission_' + Date.now(),
      description: 'Bespoke Luxury Cake Commission',
      quantity: 1,
      unitPrice: baseOrderPrice,
      total: baseOrderPrice
    });
  }

  return items;
};

export const refreshDraftInvoiceFromOrder = (order: Order, forceRefresh = false): Invoice | null => {
  const existing = getInvoiceByOrderId(order.id);
  if (!existing) return null;
  if (existing.status !== 'Draft' && !forceRefresh) return existing;

  const newItems = buildInvoiceItemsFromOrder(order);
  if (newItems.length === 0) return existing;

  const subtotal = Number(newItems.reduce((sum, it) => sum + (Number(it.total) || 0), 0).toFixed(2));
  const orderFee = Number(order.deliveryFee ?? (order as any).deliveryfee ?? 0) || 0;
  const deliveryCharge =
    orderFee > 0 || forceRefresh ? orderFee : Number(existing.deliveryCharge || 0);
  const discountValue = Number(existing.discountValue || 0);
  const discountAmount = existing.discountType === 'percentage'
    ? Number((subtotal * (discountValue / 100)).toFixed(2))
    : Math.min(subtotal, discountValue);
  const discountedSubtotal = Math.max(0, subtotal - discountAmount);
  const taxRate = Number(existing.taxRate || 0);
  const taxAmount = Number((discountedSubtotal * (taxRate / 100)).toFixed(2));
  const otherFees = Number(existing.otherFees || 0);
  const total = Number(Math.max(0, discountedSubtotal + taxAmount + deliveryCharge + otherFees).toFixed(2));

  const updatedInvoice: Invoice = {
    ...existing,
    items: newItems,
    subtotal,
    discountAmount,
    taxAmount,
    deliveryCharge,
    total,
    updatedAt: new Date().toISOString()
  };

  const invoices = [...getInvoices()];
  const idx = invoices.findIndex(i => i.id === existing.id || i.invoiceNumber === existing.invoiceNumber);
  if (idx !== -1) {
    invoices[idx] = updatedInvoice;
    persistInvoices(invoices);
    try {
      void supabase.from('invoices').upsert(updatedInvoice);
    } catch (err) {
      console.warn('Supabase draft refresh sync note:', err);
    }
  }

  return updatedInvoice;
};

export const createInvoiceFromOrder = (order: Order, persistDraft = true): Invoice => {
  const existing = getInvoiceByOrderId(order.id);
  if (existing) {
    const orderBase = Math.max(0, Number(order.totalPrice ?? 0) - Number(order.deliveryFee ?? 0));
    if (
      existing.status === 'Draft' &&
      ((existing.subtotal || 0) === 0 || (existing.items?.length || 0) === 0 || (orderBase > 0 && Math.abs((existing.subtotal || 0) - orderBase) > 0.01))
    ) {
      const refreshed = refreshDraftInvoiceFromOrder(order, true);
      if (refreshed) return refreshed;
    }
    return existing;
  }

  const orderNum = order.orderNumber || (order.id ? `ORD-${order.id.slice(0, 6).toUpperCase()}` : `ORD-${Math.floor(100000 + Math.random() * 900000)}`);
  const items = buildInvoiceItemsFromOrder(order);

  const subtotal = Number(items.reduce((sum, it) => sum + it.total, 0).toFixed(2));
  const deliveryCharge = Number(order.deliveryFee ?? (order as any).deliveryfee ?? 0) || 0;
  const total = Number((subtotal + deliveryCharge).toFixed(2));

  const created: Invoice = {
    id: 'inv_' + Math.random().toString(36).substring(2, 10),
    invoiceNumber: generateInvoiceNumber(),
    orderId: order.id,
    orderNumber: orderNum,
    customerName: order.customerName,
    customerEmail: order.email,
    customerPhone: order.phone,
    customerAddress: order.address ? `${order.address}, ${order.postcode || ''}`.trim() : (order.postcode || ''),
    status: 'Draft',
    items,
    subtotal,
    taxRate: 0,
    taxAmount: 0,
    discountType: 'percentage',
    discountValue: 0,
    discountAmount: 0,
    deliveryCharge,
    otherFees: 0,
    otherFeesDescription: '',
    total,
    notes: 'Thank you for commissioning Christos Cakes Atelier. We are honored to craft this bespoke culinary masterpiece for your celebration.',
    paymentTerms: 'A 50% non-refundable deposit is required upon receipt to secure your baking date. The remaining balance is due 14 days prior to delivery/collection.',
    issueDate: new Date().toISOString().split('T')[0],
    dueDate: order.deliveryDate || new Date(Date.now() + 86400000 * 7).toISOString().split('T')[0],
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString()
  };

  if (persistDraft) {
    const invoices = [created, ...getInvoices()];
    persistInvoices(invoices);
    try {
      void supabase.from('invoices').upsert(created);
    } catch (err) {
      console.warn('Supabase draft create sync note:', err);
    }
  }

  return created;
};

export const saveInvoice = async (invoice: Invoice): Promise<{ success: boolean; invoice: Invoice; error?: any }> => {
  const invoices = [...getInvoices()];
  const index = invoices.findIndex(i => i.id === invoice.id || i.invoiceNumber === invoice.invoiceNumber);

  const updatedInvoice: Invoice = {
    ...invoice,
    updatedAt: new Date().toISOString()
  };

  if (index !== -1) {
    invoices[index] = updatedInvoice;
  } else {
    invoices.unshift(updatedInvoice);
  }

  persistInvoices(invoices);

  // Sync to Supabase if table exists
  try {
    await supabase.from('invoices').upsert(updatedInvoice);
  } catch (err) {
    console.warn('Supabase invoice sync note:', err);
  }

  // Trigger automation synchronization based on status
  const origin = typeof window !== 'undefined' ? window.location.origin : 'https://christoscakes.co.uk';
  if (invoice.status === 'Issued') {
    syncAutomationUpdate({
      event: 'invoice.issued',
      type: 'INVOICE_ISSUED',
      orderId: invoice.orderId,
      extra: {
        invoiceId: invoice.id,
        invoiceNumber: invoice.invoiceNumber,
        orderNumber: invoice.orderNumber,
        customerName: invoice.customerName,
        customerEmail: invoice.customerEmail,
        customerPhone: invoice.customerPhone,
        total: invoice.total,
        subtotal: invoice.subtotal,
        deliveryCharge: invoice.deliveryCharge,
        taxAmount: invoice.taxAmount,
        discountAmount: invoice.discountAmount,
        dueDate: invoice.dueDate,
        issueDate: invoice.issueDate,
        status: invoice.status,
        invoiceUrl: `${origin}/invoice/${invoice.id}`,
        items: invoice.items
      },
      force: true
    }).catch(e => console.warn('Automation sync for invoice.issued failed:', e));
  } else if (invoice.status === 'Paid') {
    syncAutomationUpdate({
      event: 'invoice.paid',
      type: 'INVOICE_PAID',
      orderId: invoice.orderId,
      extra: {
        invoiceId: invoice.id,
        invoiceNumber: invoice.invoiceNumber,
        orderNumber: invoice.orderNumber,
        customerName: invoice.customerName,
        total: invoice.total,
        status: invoice.status
      },
      force: true
    }).catch(e => console.warn('Automation sync for invoice.paid failed:', e));
  }

  return { success: true, invoice: updatedInvoice };
};

export const updateInvoiceStatus = async (invoiceId: string, status: InvoiceStatus) => {
  const invoices = [...getInvoices()];
  const index = invoices.findIndex(i => i.id === invoiceId);
  if (index !== -1) {
    const updated = {
      ...invoices[index],
      status,
      updatedAt: new Date().toISOString()
    };
    invoices[index] = updated;
    persistInvoices(invoices);
    try {
      await supabase.from('invoices').update({ status, updatedAt: updated.updatedAt }).eq('id', invoiceId);
    } catch (e) {
      console.warn('Supabase updateInvoiceStatus note:', e);
    }
    await saveInvoice(updated);
  }
};

export const deleteInvoice = async (invoiceId: string) => {
  const invoices = getInvoices().filter(i => i.id !== invoiceId);
  persistInvoices(invoices);
  try {
    await supabase.from('invoices').delete().eq('id', invoiceId);
  } catch (e) {
    console.warn('Supabase deleteInvoice note:', e);
  }
};
