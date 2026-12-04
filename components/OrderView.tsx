
import React, { useEffect, useState } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { Printer, ChevronLeft, Lock, Star, Heart, Check, MessageSquare } from 'lucide-react';
import { getOrders, getSettings, syncWithSupabase, updateOrderFeedback, getOwnerSettings } from '../utils/storage';
import { supabase } from '../utils/supabase';
import { getMakeWebhookUrl } from '../services/automation';
import { Order, OwnerProfile } from '../types';
import { SHOP_POSTCODE, PICKUP_ADDRESS, LOGO_URL, PASTRIES } from '../constants';

const N8N_WEBHOOK_URL_ENV = import.meta.env.VITE_N8N_WEBHOOK_URL;

const OrderView: React.FC = () => {
  const { orderId } = useParams<{ orderId: string }>();
  const navigate = useNavigate();
  const [order, setOrder] = useState<Order | null>(null);
  const [brandLogo, setBrandLogo] = useState<string>(LOGO_URL);
  const [isAdmin, setIsAdmin] = useState<boolean | null>(null);
  const [ownerInfo, setOwnerInfo] = useState<OwnerProfile>(getOwnerSettings());


  // Customer Feedback States
  const [feedbackRating, setFeedbackRating] = useState<number>(5);
  const [feedbackHovered, setFeedbackHovered] = useState<number | null>(null);
  const [feedbackComment, setFeedbackComment] = useState<string>('');
  const [isFeedbackSubmitting, setIsFeedbackSubmitting] = useState<boolean>(false);

  useEffect(() => {
    const checkAdmin = async () => {
      // Safety timeout
      const timeout = setTimeout(() => {
        if (isAdmin === null) setIsAdmin(false);
      }, 5000);

      try {
        const { data: { session } } = await supabase.auth.getSession();
        if (!session) {
          setIsAdmin(false);
          return;
        }
        
        const { data: adminData } = await supabase
          .from('admin_users')
          .select('role')
          .eq('id', session.user.id)
          .single();
        
        setIsAdmin(adminData?.role === 'admin');
      } catch (error) {
        console.error('Admin check failed:', error);
        setIsAdmin(false);
      } finally {
        clearTimeout(timeout);
      }
    };
    checkAdmin();
  }, []);

  useEffect(() => {
    const loadOrder = async () => {
      const settings = getSettings();
      if (settings?.logoUrl) setBrandLogo(settings.logoUrl);
      setOwnerInfo(getOwnerSettings());


      if (orderId) {
        // Try local first
        let orders = getOrders();
        let foundOrder = orders.find(o => o.id === orderId);
        
        if (!foundOrder) {
          // Sync if not found locally
          orders = await syncWithSupabase() || [];
          foundOrder = orders.find(o => o.id === orderId);
        }
        
        if (foundOrder) {
          setOrder(foundOrder);
        }
      }
    };
    loadOrder();
  }, [orderId]);

  const formatDate = (dateString: string | undefined) => {
    if (!dateString) return 'N/A';
    const date = new Date(dateString);
    return isNaN(date.getTime()) ? 'Invalid Date' : date.toLocaleDateString();
  };

  const handleSubmitFeedback = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!orderId) return;
    setIsFeedbackSubmitting(true);
    await updateOrderFeedback(orderId, feedbackRating, feedbackComment);
    
    // Reload order to update view immediately
    const orders = getOrders();
    const foundOrder = orders.find(o => o.id === orderId);
    if (foundOrder) {
      setOrder({ ...foundOrder });

      // Trigger Make.com / automation for feedback notification
      const activeWebhookUrl = getMakeWebhookUrl() || N8N_WEBHOOK_URL_ENV || (() => {
        try {
          return localStorage.getItem('sweettrack_webhook_url');
        } catch {
          return null;
        }
      })();

      if (activeWebhookUrl) {
        try {
          // Send notification payload to custom Webhook
          await fetch(activeWebhookUrl, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              type: 'NEW_FEEDBACK',
              appUrl: window.location.origin + window.location.pathname,
              id: foundOrder.id,
              customerName: foundOrder.customerName,
              category: foundOrder.category,
              feedbackRating,
              feedbackComment,
              deliveryDate: foundOrder.deliveryDate,
              totalPrice: foundOrder.totalPrice
            })
          });
        } catch (webhookErr) {
          console.warn('Feedback webhook notification failed:', webhookErr);
        }
      }
    }
    setIsFeedbackSubmitting(false);
  };

  if (isAdmin === null && !order) {
    return (
      <div className="flex items-center justify-center min-h-[60vh]">
        <div className="w-12 h-12 border-4 border-pink-200 border-t-pink-600 rounded-full animate-spin" />
      </div>
    );
  }

  if (!order) {
    return (
      <div className="flex items-center justify-center min-h-[60vh]">
        <div className="text-center">
          <h2 className="text-2xl font-light text-luxury-ink font-serif">Order Not Found</h2>
          <button 
            onClick={() => navigate('/')}
            className="mt-4 text-luxury-accent font-light small-caps hover:underline"
          >
            Return to Boutique
          </button>
        </div>
      </div>
    );
  }

  const orderNumber = `ORD-${order.id.toUpperCase().slice(0, 6)}`;
  const issueDate = formatDate(order.createdAt);
  const dueDate = formatDate(order.deliveryDate);

  return (
    <div className="max-w-4xl mx-auto my-12 bg-white shadow-2xl rounded-none border border-slate-100 overflow-hidden animate-fadeIn print:shadow-none print:border-none print:m-0 print:rounded-none print:max-w-full">
      {/* TOP DECORATIVE BAR */}
      <div className="h-2 w-full bg-luxury-accent print:h-1" />
      
      <div className="p-10 md:p-20 print:p-12">
        {/* HEADER SECTION */}
        <div className="flex flex-col md:flex-row justify-between items-start gap-12 mb-20 pb-12 border-b border-slate-100">
          <div className="space-y-8">
            <div className="flex items-center gap-8">
              <div className="w-28 h-28 bg-white rounded-none flex items-center justify-center overflow-hidden shrink-0 border border-slate-100 shadow-sm p-2">
                <img 
                  src={brandLogo} 
                  alt="Christos Cakes Logo" 
                  className="w-full h-full object-contain"
                  referrerPolicy="no-referrer"
                />
              </div>
              <div>
                <h1 className="text-5xl font-light text-luxury-ink font-serif tracking-tight leading-none">Christos Cakes</h1>
                <p className="small-caps text-luxury-accent mt-3 tracking-[0.3em] text-xs">Bespoke Luxury Cakes</p>
              </div>
            </div>
            <div className="text-xs text-luxury-muted leading-relaxed space-y-1.5 opacity-80">
              <p className="small-caps text-luxury-ink font-semibold tracking-wider mb-1">Studio Location</p>
              <p>{ownerInfo.pickupAddress || PICKUP_ADDRESS}</p>
              <p>{ownerInfo.shopPostcode || SHOP_POSTCODE}, United Kingdom</p>
              <p className="pt-2 italic">www.christoscakes.co.uk</p>
            </div>
          </div>
          
          <div className="flex flex-col justify-between items-end text-right h-full">
            <div className="relative mb-12">
              <h2 className="text-9xl font-black text-slate-50 uppercase tracking-tighter select-none absolute -top-14 -right-6 z-0 opacity-40 print:opacity-10">Order</h2>
              <div className="relative z-10">
                <p className="small-caps text-luxury-muted mb-2 tracking-widest text-[10px]">Order Number</p>
                <p className="text-3xl font-light text-luxury-ink font-serif">{orderNumber}</p>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-12">
              <div>
                <p className="small-caps text-luxury-muted mb-2 tracking-widest text-[10px]">Issue Date</p>
                <p className="text-sm font-medium text-luxury-ink">{issueDate}</p>
              </div>
              <div>
                <p className="small-caps text-luxury-muted mb-2 tracking-widest text-[10px]">Event Date</p>
                <p className="text-sm font-medium text-luxury-ink">{dueDate}</p>
              </div>
            </div>
          </div>
        </div>

        {/* CLIENT & EVENT DETAILS */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-0 mb-20 border border-slate-100 rounded-none overflow-hidden shadow-sm">
          <div className="p-10 border-b md:border-b-0 md:border-r border-slate-100 bg-slate-50/50">
            <h3 className="small-caps text-luxury-muted mb-8 tracking-widest text-[10px] font-semibold">Bill To</h3>
            <div className="space-y-4">
              <p className="text-3xl font-light text-luxury-ink font-serif leading-tight">{order.customerName}</p>
              <div className="text-sm text-luxury-muted space-y-2 font-light">
                <p className="flex items-center gap-3">
                  <span className="w-1.5 h-1.5 rounded-full bg-luxury-accent/30" />
                  {order.email}
                </p>
                <p className="flex items-center gap-3">
                  <span className="w-1.5 h-1.5 rounded-full bg-luxury-accent/30" />
                  {order.phone}
                </p>
                {order.address && (
                  <p className="flex items-start gap-3 pt-3 border-t border-slate-200/50 mt-3">
                    <span className="w-1.5 h-1.5 rounded-full bg-luxury-accent/30 mt-1.5" />
                    <span className="leading-relaxed">{order.address}<br />{order.postcode}</span>
                  </p>
                )}
              </div>
            </div>
          </div>
          
          <div className="p-10 bg-white">
            <h3 className="small-caps text-luxury-muted mb-8 tracking-widest text-[10px] font-semibold">Event Logistics</h3>
            <div className="grid grid-cols-1 gap-8">
              <div>
                <p className="small-caps text-[9px] text-luxury-muted mb-2 tracking-widest">Fulfillment Type</p>
                <p className="text-xl font-light text-luxury-ink border-b border-slate-100 pb-2 inline-block min-w-[120px]">{order.fulfillmentType}</p>
              </div>
              <div className="grid grid-cols-2 gap-6">
                <div>
                  <p className="small-caps text-[9px] text-luxury-muted mb-2 tracking-widest">Collection/Delivery</p>
                  <p className="text-sm font-medium text-luxury-ink">{dueDate}</p>
                </div>
                <div>
                  <p className="small-caps text-[9px] text-luxury-muted mb-2 tracking-widest">Time Slot</p>
                  <p className="text-sm font-medium text-luxury-ink">{order.deliveryTimeSlot}</p>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* ITEMS TABLE */}
        <div className="mb-20">
          <table className="w-full">
            <thead>
              <tr className="small-caps text-luxury-muted border-b-2 border-luxury-ink/5">
                <th className="text-left py-8 px-6 tracking-widest text-[10px]">Description</th>
                <th className="text-right py-8 px-6 tracking-widest text-[10px]">Rate</th>
                <th className="text-right py-8 px-6 tracking-widest text-[10px]">Qty</th>
                <th className="text-right py-8 px-6 tracking-widest text-[10px]">Amount</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {(order.category === 'Cake' || order.category === 'Both') && (
                <tr>
                  <td className="py-12 px-6">
                    <p className="text-2xl font-light text-luxury-ink font-serif mb-4">{order.size} Bespoke Cake</p>
                    <div className="space-y-4 pl-4 border-l-2 border-luxury-accent/10">
                      <div>
                        <p className="small-caps text-[9px] text-luxury-muted tracking-widest mb-1">Flavors & Fillings</p>
                        <p className="text-xs text-luxury-muted leading-relaxed max-w-md font-light">{order.flavor || 'Not specified'}</p>
                      </div>
                      <div>
                        <p className="small-caps text-[9px] text-luxury-muted tracking-widest mb-1">Custom Message</p>
                        <p className="text-xs text-luxury-muted italic leading-relaxed max-w-md font-light">"{order.messageOnCake || 'No message requested'}"</p>
                      </div>
                      {order.inspirationImage && (
                        <div className="pt-4">
                          <p className="small-caps text-[9px] text-luxury-muted mb-3 tracking-widest">Inspiration Image</p>
                          <div className="rounded-none overflow-hidden border border-slate-100 max-w-[240px] shadow-sm">
                            <img src={order.inspirationImage} alt="Inspiration" className="w-full h-auto" referrerPolicy="no-referrer" />
                          </div>
                        </div>
                      )}
                    </div>
                  </td>
                  <td className="py-12 px-6 text-right text-sm font-medium text-luxury-muted">
                    {order.totalPrice ? (
                      order.category === 'Both' ? 'Quote' : `£${((order.totalPrice || 0) - (order.deliveryFee || 0)).toFixed(2)}`
                    ) : 'Pending'}
                  </td>
                  <td className="py-12 px-6 text-right text-sm font-medium text-luxury-muted">1</td>
                  <td className="py-12 px-6 text-right text-xl font-light text-luxury-ink font-serif">
                    {order.totalPrice ? (
                      order.category === 'Both' ? 'Quote' : `£${((order.totalPrice || 0) - (order.deliveryFee || 0)).toFixed(2)}`
                    ) : 'Pending'}
                  </td>
                </tr>
              )}
              {(order.category === 'Pastries' || order.category === 'Both') && (
                <>
                  {order.pastries?.map((pastry) => {
                    const pastryDef = PASTRIES.find(p => p.id === pastry.id);
                    const amount =
                      typeof pastry.totalPrice === 'number'
                        ? pastry.totalPrice
                        : typeof pastry.unitPrice === 'number'
                        ? pastry.unitPrice * pastry.quantity
                        : (pastryDef?.price || 0) * pastry.quantity;
                    const rate =
                      typeof pastry.unitPrice === 'number'
                        ? pastry.unitPrice
                        : pastry.quantity > 0 && amount > 0
                        ? amount / pastry.quantity
                        : (pastryDef?.price || 0);
                    
                    return (
                      <tr key={pastry.id}>
                        <td className="py-12 px-6">
                          <p className="text-2xl font-light text-luxury-ink font-serif mb-2">{pastry.name}</p>
                          <p className="text-xs text-luxury-muted font-light opacity-70 italic">
                            {pastryDef?.description || 'Custom snack & pastry selection'}
                          </p>
                        </td>
                        <td className="py-12 px-6 text-right text-sm font-medium text-luxury-muted">
                          {rate > 0 ? `£${rate.toFixed(2)}` : 'TBD'}
                        </td>
                        <td className="py-12 px-6 text-right text-sm font-medium text-luxury-muted">{pastry.quantity}</td>
                        <td className="py-12 px-6 text-right text-xl font-light text-luxury-ink font-serif">
                          {amount > 0 ? `£${amount.toFixed(2)}` : 'TBD'}
                        </td>
                      </tr>
                    );
                  })}
                  {order.category === 'Pastries' && (!order.pastries || order.pastries.length === 0) && (
                    <tr>
                      <td colSpan={4} className="py-12 px-6 text-center text-luxury-muted italic">No items selected</td>
                    </tr>
                  )}
                </>
              )}
              {order.deliveryFee !== undefined && order.deliveryFee > 0 && (
                <tr>
                  <td className="py-10 px-6">
                    <p className="text-xl font-light text-luxury-ink font-serif">Luxury Delivery Service</p>
                    <p className="text-xs text-luxury-muted mt-2 font-light opacity-70">Professional hand-delivery to {order.postcode}</p>
                  </td>
                  <td className="py-10 px-6 text-right text-sm font-medium text-luxury-muted">£{(order.deliveryFee || 0).toFixed(2)}</td>
                  <td className="py-10 px-6 text-right text-sm font-medium text-luxury-muted">1</td>
                  <td className="py-10 px-6 text-right text-xl font-light text-luxury-ink font-serif">£{(order.deliveryFee || 0).toFixed(2)}</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        {/* TOTALS & TERMS */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-16 items-start">
          <div className="lg:col-span-7 space-y-10">
            <div className="bg-slate-50/50 p-10 rounded-none border border-slate-100">
              <h3 className="small-caps text-luxury-muted mb-8 tracking-widest text-[10px] font-semibold">Terms & Conditions</h3>
              <ul className="text-[10px] text-luxury-muted space-y-4 leading-relaxed font-light">
                <li className="flex gap-4">
                  <span className="text-luxury-accent font-bold opacity-50">01</span>
                  <span>A 50% non refundable deposit is require to confirm all bespoke orders.</span>
                </li>
                <li className="flex gap-4">
                  <span className="text-luxury-accent font-bold opacity-50">02</span>
                  <span>The deposit must be paid minimum of 6weeks before collection date to secure your booking.</span>
                </li>
                <li className="flex gap-4">
                  <span className="text-luxury-accent font-bold opacity-50">03</span>
                  <span>The remaining 50% balance must be paid atleast 2weeks before collection/delivery date.</span>
                </li>
                <li className="flex gap-4">
                  <span className="text-luxury-accent font-bold opacity-50">04</span>
                  <span>Store your luxury cake in a cool, dry place away from direct sunlight. Refrigeration recommended for fresh cream designs.</span>
                </li>
              </ul>
            </div>

            <div className="bg-white p-10 rounded-none border-l-4 border-luxury-accent shadow-sm">
              <h3 className="small-caps text-luxury-accent mb-8 tracking-widest text-[10px] font-bold">Secure Bank Transfer</h3>
              <div className="grid grid-cols-2 gap-y-6 gap-x-12">
                <div>
                  <p className="small-caps text-[9px] text-luxury-muted mb-2 tracking-widest">Bank Name</p>
                  <p className="text-sm font-semibold text-luxury-ink">{ownerInfo.bankName || 'Monzo'}</p>
                </div>
                <div>
                  <p className="small-caps text-[9px] text-luxury-muted mb-2 tracking-widest">Account Name</p>
                  <p className="text-sm font-semibold text-luxury-ink">{ownerInfo.accountName || 'Christianah Alade'}</p>
                </div>
                <div>
                  <p className="small-caps text-[9px] text-luxury-muted mb-2 tracking-widest">Sort Code</p>
                  <p className="text-sm font-medium text-luxury-ink font-mono tracking-tighter">{ownerInfo.sortCode || '04-00-03'}</p>
                </div>
                <div>
                  <p className="small-caps text-[9px] text-luxury-muted mb-2 tracking-widest">Account Number</p>
                  <p className="text-sm font-medium text-luxury-ink font-mono tracking-tighter">{ownerInfo.accountNumber || '90709406'}</p>
                </div>
                <div className="col-span-2 pt-4 border-t border-slate-100">
                  <p className="small-caps text-luxury-accent mb-1 text-[10px] tracking-widest font-bold">Reference</p>
                  <p className="text-xs font-light text-luxury-muted italic">{ownerInfo.reference || 'Please use your full name as the reference only.'}</p>
                </div>
              </div>
            </div>
          </div>
          
          <div className="lg:col-span-5 space-y-6">
            <div className="space-y-3 px-6">
              <div className="flex justify-between small-caps text-luxury-muted text-[10px] tracking-widest">
                <span>Subtotal</span>
                <span className="text-luxury-ink font-medium">{order.totalPrice ? `£${((order.totalPrice || 0) - (order.deliveryFee || 0)).toFixed(2)}` : 'Pending'}</span>
              </div>
              {order.deliveryFee > 0 && (
                <div className="flex justify-between small-caps text-luxury-muted text-[10px] tracking-widest">
                  <span>Delivery Fee</span>
                  <span className="text-luxury-ink font-medium">£{(order.deliveryFee || 0).toFixed(2)}</span>
                </div>
              )}
              <div className="flex justify-between small-caps text-luxury-muted text-[10px] tracking-widest">
                <span>VAT (0%)</span>
                <span className="text-luxury-ink font-medium">£0.00</span>
              </div>
            </div>
            
            <div className="bg-luxury-ink text-white p-10 rounded-none shadow-2xl transform hover:scale-[1.02] transition-transform print:bg-white print:text-black print:border-4 print:border-black print:shadow-none">
              <span className="small-caps text-white/60 tracking-[0.3em] text-[10px] mb-4 block print:text-black/60">Total Amount Due</span>
              <span className="text-6xl font-light font-serif leading-none block">
                {order.totalPrice ? `£${(order.totalPrice || 0).toFixed(2)}` : 'Pending'}
              </span>
            </div>
            
            <div className="pt-8 px-6 text-right space-y-2">
              <p className="small-caps text-luxury-muted tracking-widest text-[9px]">Payment Method</p>
              <p className="text-sm font-semibold text-luxury-ink">Bank Transfer</p>
              <div className="flex items-center justify-end gap-2 mt-4">
                <div className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
                <p className="text-[10px] text-emerald-600 font-medium uppercase tracking-widest">Awaiting Payment</p>
              </div>
            </div>
          </div>
        </div>

        {/* CLIENT FEEDBACK PORTION */}
        {order.status === 'Completed' && (
          <div className="mt-24 pt-16 border-t border-slate-100 print:hidden">
            <div className="bg-stone-50/50 border border-stone-100 p-10 md:p-14 rounded-none shadow-sm relative overflow-hidden text-left">
              <div className="absolute top-0 right-0 w-32 h-32 bg-pink-100/10 rounded-full blur-2xl -z-10 translate-y-[-20%] translate-x-[20%]" />
              
              <div className="max-w-2xl mx-auto text-center">
                <div className="w-12 h-12 bg-pink-50 rounded-full flex items-center justify-center mx-auto mb-6">
                  <Heart className="h-5 w-5 text-luxury-accent fill-luxury-accent/10" strokeWidth={1.5} />
                </div>
                
                {order.feedbackRating ? (
                  /* Feedback Already Received View */
                  <div className="space-y-6">
                    <h3 className="text-2xl font-light text-luxury-ink font-serif tracking-tight">Atelier Experience Received</h3>
                    <p className="text-xs text-luxury-muted max-w-md mx-auto font-light leading-relaxed">
                      Thank you for sharing your bespoke experience! Your feedback has been registered with our team to help preserve the finest standards of pastry craftsmanship.
                    </p>
                    
                    <div className="bg-white p-8 border border-stone-100/80 shadow-sm rounded-none inline-block w-full max-w-lg mt-4 text-left">
                      <div className="flex justify-between items-center mb-6">
                        <div className="flex gap-1">
                          {[1, 2, 3, 4, 5].map((s) => (
                            <Star 
                              key={s} 
                              className={`h-4 w-4 ${s <= (order.feedbackRating || 0) ? 'text-amber-500 fill-amber-500' : 'text-stone-200'}`} 
                              strokeWidth={1.5} 
                            />
                          ))}
                        </div>
                        <span className="text-[9px] font-mono text-luxury-muted tracking-widest uppercase bg-stone-150 px-3 py-1">
                          {order.feedbackCreatedAt ? new Date(order.feedbackCreatedAt).toLocaleDateString() : 'Awaiting Date'}
                        </span>
                      </div>
                      
                      {order.feedbackComment ? (
                        <div className="relative">
                          <span className="text-4xl text-pink-200 font-serif absolute -top-4 -left-2 select-none leading-none">“</span>
                          <p className="text-sm text-luxury-muted italic leading-relaxed pl-4 relative z-10 font-serif">
                            {order.feedbackComment}
                          </p>
                        </div>
                      ) : (
                        <p className="text-xs text-stone-400 italic">No custom reflection written.</p>
                      )}
                    </div>
                  </div>
                ) : (
                  /* Feedback Submission View */
                  <form onSubmit={handleSubmitFeedback} className="space-y-8">
                    <div className="space-y-3 text-center">
                      <p className="small-caps text-[9px] text-luxury-muted tracking-[0.3em] uppercase">Bespoke Recollections</p>
                      <h3 className="text-3xl font-light text-luxury-ink font-serif tracking-tight">How was your Atelier experience?</h3>
                      <p className="text-xs text-luxury-muted max-w-md mx-auto font-light leading-relaxed">
                        We invite you to share your feedback. Each nuance helps us refine our recipes, delivery, and bespoke detail for future commissions.
                      </p>
                    </div>

                    {/* Star Selector */}
                    <div className="flex flex-col items-center gap-3 py-2 text-center">
                      <div className="flex gap-1.5 justify-center">
                        {[1, 2, 3, 4, 5].map((s) => (
                          <button
                            type="button"
                            key={s}
                            onClick={() => setFeedbackRating(s)}
                            onMouseEnter={() => setFeedbackHovered(s)}
                            onMouseLeave={() => setFeedbackHovered(null)}
                            className="p-1 transition-transform active:scale-95 duration-100"
                          >
                            <Star 
                              className={`h-7 w-7 transition-colors ${
                                s <= (feedbackHovered !== null ? feedbackHovered : feedbackRating) 
                                  ? 'text-amber-400 fill-amber-400' 
                                  : 'text-stone-300'
                              }`} 
                              strokeWidth={1.5} 
                            />
                          </button>
                        ))}
                      </div>
                      <span className="text-[10px] font-mono uppercase tracking-[0.2em] text-luxury-accent font-semibold h-4">
                        {
                          (feedbackHovered !== null ? feedbackHovered : feedbackRating) === 5 ? 'Exquisite (5/5)' :
                          (feedbackHovered !== null ? feedbackHovered : feedbackRating) === 4 ? 'Beautiful (4/5)' :
                          (feedbackHovered !== null ? feedbackHovered : feedbackRating) === 3 ? 'Satisfactory (3/5)' :
                          (feedbackHovered !== null ? feedbackHovered : feedbackRating) === 2 ? 'Needs Attention (2/5)' : 'Unsatisfactory (1/5)'
                        }
                      </span>
                    </div>

                    {/* Comment Field */}
                    <div className="space-y-2 text-left max-w-lg mx-auto">
                      <label className="block text-[9px] font-mono font-medium text-luxury-muted uppercase tracking-widest">Your Experience Reflection (Optional)</label>
                      <textarea
                        rows={4}
                        placeholder="Please tell us about the product craftsmanship, taste, appearance, and your fulfillment experience..."
                        value={feedbackComment}
                        onChange={(e) => setFeedbackComment(e.target.value)}
                        className="w-full p-5 bg-white border border-stone-200 text-sm font-light text-luxury-ink placeholder:text-stone-300 outline-none focus:border-luxury-accent transition-colors leading-relaxed shadow-sm resize-none rounded-none"
                      />
                    </div>

                    <div className="pt-2 text-center">
                      <button
                        type="submit"
                        disabled={isFeedbackSubmitting}
                        className="px-12 py-4 bg-luxury-ink hover:bg-luxury-accent text-white font-serif uppercase tracking-[0.25em] text-[10px] transition-all duration-300 active:scale-[0.98] disabled:opacity-40"
                      >
                        {isFeedbackSubmitting ? 'Recording Reflection...' : 'Record Impression'}
                      </button>
                    </div>
                  </form>
                )}
              </div>
            </div>
          </div>
        )}

        {/* FOOTER ACTIONS */}
        <div className="mt-24 pt-16 border-t border-slate-100 flex flex-col items-center">
          <p className="small-caps text-luxury-muted mb-12 opacity-40 tracking-[0.4em] text-[10px]">Thank you for choosing Christos Cakes</p>
          <div className="flex flex-wrap justify-center gap-6 print:hidden">
            <button 
              onClick={() => window.print()}
              className="px-12 py-5 bg-luxury-ink text-white rounded-none small-caps hover:bg-luxury-accent transition-all shadow-xl active:scale-95 flex items-center gap-4 tracking-widest font-semibold"
            >
              <Printer className="h-5 w-5" strokeWidth={1.5} />
              Print Order
            </button>
            <button 
              onClick={() => navigate(-1)}
              className="px-12 py-5 bg-white text-luxury-muted rounded-none small-caps border border-slate-200 hover:bg-slate-50 transition-all active:scale-95 tracking-widest"
            >
              Go Back
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

export default OrderView;
