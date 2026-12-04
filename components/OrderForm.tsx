
import React, { useState, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { motion } from 'motion/react';
import { 
  Cake, 
  Cookie, 
  Store, 
  Truck, 
  Calendar, 
  Clock, 
  ChevronLeft, 
  X, 
  Check, 
  Instagram, 
  Image as ImageIcon, 
  Trash2, 
  Plus, 
  Minus, 
  FileText,
  Info,
  ChevronDown,
  Smartphone
} from 'lucide-react';
import { SIZES, SHOP_POSTCODE, PICKUP_ADDRESS, INSTAGRAM_URL, PASTRIES as DEFAULT_PASTRIES } from '../constants';
import { getCakeMessageSuggestion, getDistanceBetweenPostcodes } from '../services/gemini';
import { saveOrder, getStoredPastries, getOwnerSettings } from '../utils/storage';
import { getMakeWebhookUrl, syncAutomationUpdate } from '../services/automation';
import { Order, FulfillmentType, OrderCategory } from '../types';

const UK_POSTCODE_REGEX = /^[A-Z]{1,2}[0-9][A-Z0-9]? ?[0-9][A-Z]{2}$/i;

const N8N_WEBHOOK_URL_ENV = import.meta.env.VITE_N8N_WEBHOOK_URL;

const OrderForm: React.FC = () => {
  const navigate = useNavigate();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [step, setStep] = useState(1);
  const [loading, setLoading] = useState(false);
  const [distanceLoading, setDistanceLoading] = useState(false);
  const [aiSuggestions, setAiSuggestions] = useState<string[]>([]);
  const [calculatedDistance, setCalculatedDistance] = useState<number | null>(null);
  const [isSuccess, setIsSuccess] = useState(false);
  const [pastries, setPastries] = useState(getStoredPastries() || DEFAULT_PASTRIES);
  const [order, setOrder] = useState<Partial<Order>>({
    fulfillmentType: 'Collection',
    category: 'Cake',
    pastries: [],
    flavor: '',
    size: SIZES[0].label,
    deliveryFee: 0,
    status: 'New Order',
    orderNumber: 'ORD-' + Math.floor(100000 + Math.random() * 900000),
    createdAt: new Date().toISOString(),
    id: Math.random().toString(36).substr(2, 9),
    customerName: '',
    email: '',
    phone: '',
    postcode: '',
    address: '',
    deliveryDate: '',
    deliveryTimeSlot: '',
    messageOnCake: '',
    numberOfTiers: 1,
    tierArrangement: '',
    inspirationLink: '',
  });

  const [pastryModes, setPastryModes] = useState<Record<string, 'pack' | 'custom'>>({});
  const [priceDrafts, setPriceDrafts] = useState<Record<string, string>>({});
  const [customSnackName, setCustomSnackName] = useState('');
  const [customSnackQty, setCustomSnackQty] = useState<string>('');
  const [customSnackPrice, setCustomSnackPrice] = useState<string>('');

  const extractPackSize = (name: string): number | null => {
    const match = name.match(/Pack of (\d+)/i);
    return match ? parseInt(match[1], 10) : null;
  };

  const getBaseSnackName = (name: string): string => {
    return name
      .replace(/\s*\(Pack of \d+\)/i, '')
      .replace(/\s*-\s*Pack of \d+/i, '')
      .trim();
  };

  const getDefaultUnitPrice = (pastryDef: any, mode: 'pack' | 'custom'): number => {
    const basePrice = Number(pastryDef?.price || 0);
    if (basePrice <= 0) return 0;
    if (mode === 'pack') return basePrice;
    const packSize = extractPackSize(pastryDef?.name || '');
    if (packSize && packSize > 0) {
      return Number((basePrice / packSize).toFixed(2));
    }
    return basePrice;
  };

  const getPastryItemTotal = (p: any): number => {
    if (typeof p.totalPrice === 'number' && !Number.isNaN(p.totalPrice)) {
      return p.totalPrice;
    }
    if (typeof p.unitPrice === 'number' && !Number.isNaN(p.unitPrice)) {
      return Number((p.unitPrice * (p.quantity || 0)).toFixed(2));
    }
    const pastryDef = pastries.find((pd: any) => pd.id === p.id);
    const mode = p.orderMode || pastryModes[p.id] || 'pack';
    return Number((getDefaultUnitPrice(pastryDef, mode) * (p.quantity || 0)).toFixed(2));
  };

  const calculatePastryTotal = () => {
    if ((order.category !== 'Pastries' && order.category !== 'Both') || !order.pastries) return 0;
    return order.pastries.reduce((total, p) => total + getPastryItemTotal(p), 0);
  };

  const handlePastryModeChange = (pastryDef: any, newMode: 'pack' | 'custom') => {
    setPastryModes(prev => ({ ...prev, [pastryDef.id]: newMode }));
    const displayName =
      newMode === 'custom'
        ? `${getBaseSnackName(pastryDef.name)} (Custom Snack Qty)`
        : pastryDef.name;
    const defaultUnit = getDefaultUnitPrice(pastryDef, newMode);

    setOrder(prev => {
      const currentPastries = prev.pastries || [];
      const existing = currentPastries.find(p => p.id === pastryDef.id);
      if (!existing) return prev;

      const updatedTotal = existing.isCustomPrice
        ? existing.totalPrice
        : Number((defaultUnit * (existing.quantity || 0)).toFixed(2));

      return {
        ...prev,
        pastries: currentPastries.map(p =>
          p.id === pastryDef.id
            ? {
                ...p,
                name: displayName,
                orderMode: newMode,
                unitPrice: defaultUnit,
                totalPrice: updatedTotal
              }
            : p
        )
      };
    });
  };

  const handlePastryQuantity = (pastryDef: any, delta: number) => {
    const mode = pastryModes[pastryDef.id] || (Number(pastryDef?.price || 0) === 0 ? 'custom' : 'pack');
    const displayName =
      mode === 'custom' && extractPackSize(pastryDef.name)
        ? `${getBaseSnackName(pastryDef.name)} (Custom Snack Qty)`
        : pastryDef.name;
    const defaultUnit = getDefaultUnitPrice(pastryDef, mode);

    setOrder(prev => {
      const currentPastries = prev.pastries || [];
      const existing = currentPastries.find(p => p.id === pastryDef.id);

      if (existing) {
        const newQuantity = Math.max(0, (existing.quantity || 0) + delta);
        if (newQuantity === 0 && !existing.isCustomPrice) {
          return { ...prev, pastries: currentPastries.filter(p => p.id !== pastryDef.id) };
        }
        const nextTotal = existing.isCustomPrice
          ? (existing.totalPrice ?? 0)
          : Number((defaultUnit * newQuantity).toFixed(2));
        const unit = existing.isCustomPrice
          ? (newQuantity > 0 ? Number((nextTotal / newQuantity).toFixed(4)) : nextTotal)
          : defaultUnit;
        return {
          ...prev,
          pastries: currentPastries.map(p =>
            p.id === pastryDef.id
              ? {
                  ...p,
                  name: displayName,
                  orderMode: mode,
                  quantity: newQuantity,
                  unitPrice: unit,
                  totalPrice: nextTotal
                }
              : p
          )
        };
      } else if (delta > 0) {
        return {
          ...prev,
          pastries: [
            ...currentPastries,
            {
              id: pastryDef.id,
              name: displayName,
              quantity: delta,
              orderMode: mode,
              unitPrice: defaultUnit,
              totalPrice: Number((defaultUnit * delta).toFixed(2)),
              isCustomPrice: false
            }
          ]
        };
      }
      return prev;
    });
  };

  const setPastryQuantity = (pastryDef: any, rawValue: string) => {
    const parsed = parseInt(rawValue, 10);
    const newQuantity = Number.isNaN(parsed) ? 0 : Math.max(0, parsed);
    const mode = pastryModes[pastryDef.id] || (Number(pastryDef?.price || 0) === 0 ? 'custom' : 'pack');
    const displayName =
      mode === 'custom' && extractPackSize(pastryDef.name)
        ? `${getBaseSnackName(pastryDef.name)} (Custom Snack Qty)`
        : pastryDef.name;
    const defaultUnit = getDefaultUnitPrice(pastryDef, mode);

    setOrder(prev => {
      const currentPastries = prev.pastries || [];
      const existing = currentPastries.find(p => p.id === pastryDef.id);

      if (newQuantity === 0 && !existing?.isCustomPrice) {
        return { ...prev, pastries: currentPastries.filter(p => p.id !== pastryDef.id) };
      }

      if (existing) {
        const nextTotal = existing.isCustomPrice
          ? (existing.totalPrice ?? 0)
          : Number((defaultUnit * newQuantity).toFixed(2));
        const unit = existing.isCustomPrice
          ? (newQuantity > 0 ? Number((nextTotal / newQuantity).toFixed(4)) : nextTotal)
          : defaultUnit;
        return {
          ...prev,
          pastries: currentPastries.map(p =>
            p.id === pastryDef.id
              ? {
                  ...p,
                  name: displayName,
                  orderMode: mode,
                  quantity: newQuantity,
                  unitPrice: unit,
                  totalPrice: nextTotal
                }
              : p
          )
        };
      } else {
        return {
          ...prev,
          pastries: [
            ...currentPastries,
            {
              id: pastryDef.id,
              name: displayName,
              quantity: newQuantity,
              orderMode: mode,
              unitPrice: defaultUnit,
              totalPrice: Number((defaultUnit * newQuantity).toFixed(2)),
              isCustomPrice: false
            }
          ]
        };
      }
    });
  };

  const resetPastryPrice = (pastryDef: any) => {
    setPriceDrafts(prev => {
      const copy = { ...prev };
      delete copy[pastryDef.id];
      return copy;
    });
    const mode = pastryModes[pastryDef.id] || (Number(pastryDef?.price || 0) === 0 ? 'custom' : 'pack');
    const defaultUnit = getDefaultUnitPrice(pastryDef, mode);
    setOrder(prev => {
      const currentPastries = prev.pastries || [];
      const existing = currentPastries.find(p => p.id === pastryDef.id);
      if (!existing) return prev;
      if (existing.quantity === 0) {
        return { ...prev, pastries: currentPastries.filter(p => p.id !== pastryDef.id) };
      }
      return {
        ...prev,
        pastries: currentPastries.map(p =>
          p.id === pastryDef.id
            ? {
                ...p,
                isCustomPrice: false,
                unitPrice: defaultUnit,
                totalPrice: Number((defaultUnit * existing.quantity).toFixed(2))
              }
            : p
        )
      };
    });
  };

  const setPastryPrice = (pastryDef: any, rawPrice: string) => {
    setPriceDrafts(prev => ({ ...prev, [pastryDef.id]: rawPrice }));
    const mode = pastryModes[pastryDef.id] || (Number(pastryDef?.price || 0) === 0 ? 'custom' : 'pack');
    const displayName =
      mode === 'custom' && extractPackSize(pastryDef.name)
        ? `${getBaseSnackName(pastryDef.name)} (Custom Snack Qty)`
        : pastryDef.name;

    const parsedPrice = parseFloat(rawPrice);
    const safePrice = rawPrice.trim() === '' || Number.isNaN(parsedPrice) ? 0 : Math.max(0, parsedPrice);

    setOrder(prev => {
      const currentPastries = prev.pastries || [];
      const existing = currentPastries.find(p => p.id === pastryDef.id);

      if (existing) {
        const qty = existing.quantity || 0;
        return {
          ...prev,
          pastries: currentPastries.map(p =>
            p.id === pastryDef.id
              ? {
                  ...p,
                  name: displayName,
                  orderMode: mode,
                  totalPrice: safePrice,
                  unitPrice: qty > 0 ? Number((safePrice / qty).toFixed(4)) : safePrice,
                  isCustomPrice: true
                }
              : p
          )
        };
      } else {
        return {
          ...prev,
          pastries: [
            ...currentPastries,
            {
              id: pastryDef.id,
              name: displayName,
              quantity: 0,
              orderMode: mode,
              unitPrice: safePrice,
              totalPrice: safePrice,
              isCustomPrice: true
            }
          ]
        };
      }
    });
  };

  const handleAddCustomSnack = () => {
    const trimmedName = customSnackName.trim();
    const qty = Math.max(1, parseInt(customSnackQty, 10) || 1);
    const price = Math.max(0, parseFloat(customSnackPrice) || 0);
    if (!trimmedName) return;

    const newItem = {
      id: 'custom_' + Math.random().toString(36).substring(2, 8),
      name: `${trimmedName} (Custom Snack)`,
      quantity: qty,
      orderMode: 'custom' as const,
      unitPrice: Number((price / qty).toFixed(2)),
      totalPrice: price,
      isCustomPrice: true
    };

    setOrder(prev => ({
      ...prev,
      pastries: [...(prev.pastries || []), newItem]
    }));
    setCustomSnackName('');
    setCustomSnackQty('');
    setCustomSnackPrice('');
  };

  const handleRemovePastryItem = (id: string) => {
    setOrder(prev => ({
      ...prev,
      pastries: (prev.pastries || []).filter(p => p.id !== id)
    }));
  };

  const activeWebhookUrl = getMakeWebhookUrl() || N8N_WEBHOOK_URL_ENV || (() => {
    try {
      return localStorage.getItem('sweettrack_webhook_url');
    } catch (e) {
      return null;
    }
  })();

  const handlePostcodeChange = async (postcode: string) => {
    const pc = postcode.toUpperCase().trim();
    setOrder(prev => ({ ...prev, postcode: pc }));
    
    if (UK_POSTCODE_REGEX.test(pc)) {
      setDistanceLoading(true);
      try {
        const basePostcode = getOwnerSettings().shopPostcode || SHOP_POSTCODE;
        const miles = await getDistanceBetweenPostcodes(basePostcode, pc);
        setCalculatedDistance(miles);
        setOrder(prev => ({ ...prev, distance: miles }));
      } catch (error) {
        console.error(error);
      } finally {
        setDistanceLoading(false);
      }
    } else {
      setCalculatedDistance(null);
      setOrder(prev => ({ ...prev, distance: undefined }));
    }
  };

  useEffect(() => {
    if (order.fulfillmentType === 'Collection') {
      setOrder(prev => ({ ...prev, deliveryFee: 0, postcode: '', distance: undefined }));
      setCalculatedDistance(null);
    }
  }, [order.fulfillmentType]);

  const handleAiHelp = async () => {
    setLoading(true);
    const suggestions = await getCakeMessageSuggestion('Birthday', 'a loved one', 'warm and elegant');
    setAiSuggestions(suggestions);
    setLoading(false);
  };

  const handleImageUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      const reader = new FileReader();
      reader.onloadend = () => {
        setOrder(prev => ({ ...prev, inspirationImage: reader.result as string }));
      };
      reader.readAsDataURL(file);
    }
  };

  const handleFinish = async () => {
    setLoading(true);
    const cleanedPastries = (order.pastries || [])
      .filter(p => (p.quantity || 0) > 0 || (p.totalPrice || 0) > 0)
      .map(p => {
        const qty = p.quantity || 0;
        const lineTotal = getPastryItemTotal(p);
        const unitPrice = qty > 0 ? Number((lineTotal / qty).toFixed(4)) : lineTotal;
        return {
          ...p,
          totalPrice: lineTotal,
          unitPrice
        };
      });
    const pastryTotal = cleanedPastries.reduce((sum, p) => sum + (p.totalPrice || 0), 0);
    const finalOrder = {
      ...order,
      pastries: cleanedPastries,
      totalPrice: (order.category === 'Pastries' || order.category === 'Both') ? pastryTotal : (order.totalPrice || 0),
      deliveryFee: order.deliveryFee || 0,
    } as Order;
    
    console.log('Attempting to save order:', finalOrder.id);
    const result = await saveOrder(finalOrder);
    if (!result.success) {
      const errorMsg = (result.error as any)?.message || 'Unknown database error';
      console.error('Order save failed:', result.error);
      alert(`There was an issue saving your order: ${errorMsg}. Please try again or contact us directly.`);
      setLoading(false);
      return;
    }

    // Send to n8n if configured
    if (activeWebhookUrl) {
      try {
        // Remove large image data before sending to webhook to prevent payload size issues
        const { inspirationImage, ...orderData } = finalOrder;
        
        await fetch(activeWebhookUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ 
            ...orderData, 
            type: 'NEW_ORDER',
            appUrl: window.location.origin 
          })
        });
      } catch (err) {
        console.error('Failed to send order to n8n:', err);
      }
    }

    setLoading(false);
    setIsSuccess(true);
    
    // Simulate real notification sound or haptic feedback intent
    if ('vibrate' in navigator) {
      navigator.vibrate([100, 50, 100]);
    }
  };

  const isPostcodeValid = () => {
    if (order.fulfillmentType === 'Collection') return true;
    if (!order.postcode) return false;
    return UK_POSTCODE_REGEX.test(order.postcode.trim());
  };

  if (isSuccess) {
    return (
      <div className="animate-fadeIn min-h-[70vh] flex items-center justify-center py-12 px-4 relative overflow-hidden">
        {/* Background Atmosphere */}
        <div className="absolute top-0 left-1/2 -translate-x-1/2 w-[60rem] h-[60rem] bg-pink-100/20 rounded-full blur-[120px] -z-10" />
        
        <div className="glass-card rounded-[4rem] p-12 md:p-24 max-w-3xl w-full text-center relative overflow-hidden shadow-[0_50px_120px_rgba(219,39,119,0.12)] border-white/90">
          <div className="absolute top-0 left-0 w-full h-[3.5px] bg-gradient-to-r from-pink-500 via-rose-300 to-pink-600" />
          
          <motion.div 
            initial={{ scale: 0, rotate: -25 }}
            animate={{ scale: 1, rotate: 0 }}
            transition={{ type: "spring", damping: 12, stiffness: 200 }}
            className="w-32 h-32 bg-pink-50 rounded-[2.5rem] flex items-center justify-center mx-auto mb-12 border border-pink-100 shadow-inner group"
          >
            <Check className="h-16 w-16 text-pink-600 group-hover:scale-110 transition-transform" strokeWidth={2} />
          </motion.div>
          
          <h2 className="text-7xl font-serif text-pink-950 mb-8 leading-[0.85] tracking-tighter">
            Your journey <br /><span className="italic text-pink-600 font-light">begins today</span>
          </h2>
          <div className="w-12 h-1 bg-pink-100 mx-auto mb-10 rounded-full" />
          <p className="text-slate-500 mb-16 leading-relaxed font-medium text-lg max-w-lg mx-auto">
            Thank you, <span className="text-pink-800 font-serif italic text-xl">{order.customerName}</span>. Your vision is being reviewed at our atelier. We look forward to creating something extraordinary together.
          </p>
          
          <div className="grid grid-cols-1 md:grid-cols-2 gap-8 mb-16">
            <div className="bg-white/40 backdrop-blur-md p-8 rounded-[2.5rem] border border-white/80 text-left animate-slideIn shadow-sm" style={{ animationDelay: '0.2s' }}>
              <div className="flex items-center gap-4 mb-5">
                <div className="p-3 bg-pink-50 rounded-2xl border border-pink-100">
                  <Smartphone className="h-5 w-5 text-pink-500" strokeWidth={1.5} />
                </div>
                <span className="text-[10px] font-bold text-slate-400 uppercase tracking-[0.4em]">Client Alert</span>
              </div>
              <p className="text-sm font-bold text-slate-800">Confirmation dispatched to {order.phone}</p>
            </div>

            <div className="bg-white/40 backdrop-blur-md p-8 rounded-[2.5rem] border border-white/80 text-left animate-slideIn shadow-sm" style={{ animationDelay: '0.4s' }}>
              <div className="flex items-center gap-4 mb-5">
                <div className="p-3 bg-pink-50 rounded-2xl border border-pink-100">
                  <Info className="h-5 w-5 text-pink-500" strokeWidth={1.5} />
                </div>
                <span className="text-[10px] font-bold text-slate-400 uppercase tracking-[0.4em]">Atelier Ping</span>
              </div>
              <p className="text-sm font-bold text-slate-800">The baker is reviewing your bespoke design.</p>
            </div>
          </div>

          <div className="flex flex-col gap-6">
            <motion.button 
              whileHover={{ scale: 1.02, y: -4 }}
              whileTap={{ scale: 0.98 }}
              onClick={() => navigate(`/order/${order.id}`)}
              className="w-full bg-pink-700 text-white py-7 rounded-full font-bold text-sm tracking-[0.3em] hover:bg-pink-800 transition-all shadow-2xl shadow-pink-200/40 uppercase flex items-center justify-center gap-4 border border-white/20"
            >
              VIEW ORDER
              <FileText className="h-5 w-5" strokeWidth={2} />
            </motion.button>
            <button 
              onClick={() => navigate('/')}
              className="w-full text-slate-400 py-4 rounded-full font-bold text-[10px] tracking-[0.5em] hover:text-pink-600 transition-all uppercase"
            >
              Return to Boutique
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="relative max-w-4xl mx-auto">
      {/* Visual "Stack" Layers */}
      <div className="absolute -inset-4 bg-white/20 rounded-[4rem] -z-10 blur-xl" />
      <div className="absolute inset-2 bg-pink-100/10 rounded-[3.5rem] -z-10 translate-y-4" />
      
      <div className="glass-card rounded-[4rem] p-10 md:p-20 mb-20 shadow-[0_45px_100px_rgba(219,39,119,0.06)] animate-slideIn border-white/90 relative overflow-hidden">
        {/* Subtle decorative background elements */}
        <div className="absolute top-0 right-0 w-64 h-64 bg-pink-100/20 rounded-full blur-3xl -translate-y-1/2 translate-x-1/2 -z-10" />
        <div className="absolute bottom-0 left-0 w-80 h-80 bg-rose-100/10 rounded-full blur-3xl translate-y-1/2 -translate-x-1/2 -z-10" />

      <div className="flex justify-between items-center mb-16 px-4">
        <button 
          onClick={() => setStep(prev => Math.max(1, prev - 1))} 
          className={`text-slate-400 p-3 hover:bg-pink-50 hover:text-pink-800 rounded-full transition-all group ${step === 1 ? 'invisible' : ''}`}
        >
          <ChevronLeft className="h-5 w-5 group-hover:-translate-x-1 transition-transform" strokeWidth={1.5} />
        </button>
        
        <div className="flex flex-col items-center gap-4">
          {/* Desktop Stepper */}
          <div className="hidden md:flex items-center gap-4 text-[10px] font-mono tracking-[0.25em] text-slate-400 uppercase font-medium">
            {[
              { id: 1, label: 'Selection' },
              { id: 2, label: 'Logistics' },
              { id: 3, label: 'Design' },
              { id: 4, label: 'Pastries' },
              { id: 5, label: 'Review' }
            ].map((s, idx) => (
              <React.Fragment key={s.id}>
                {idx > 0 && <span className="text-pink-100 font-light">|</span>}
                <span className={`transition-colors duration-500 ${step === s.id ? 'text-pink-800 font-bold' : step > s.id ? 'text-pink-400' : 'text-slate-300'}`}>
                  0{s.id} {s.label}
                </span>
              </React.Fragment>
            ))}
          </div>

          {/* Mobile Stepper */}
          <div className="md:hidden flex items-center gap-2">
            <span className="text-[10px] font-mono tracking-[0.3em] uppercase text-pink-400">Atelier Commission</span>
            <span className="text-[11px] font-mono font-bold text-pink-950 px-2 py-0.5 bg-pink-100/50 rounded-md">
              0{step} / 05
            </span>
          </div>
          
          <div className="flex gap-1.5">
            {[1, 2, 3, 4, 5].map((i) => (
              <div 
                key={i}
                className={`h-[2px] transition-all duration-1000 ${
                  step === i ? 'bg-gradient-to-r from-pink-600 to-rose-600 w-12' : 
                  step > i ? 'bg-pink-200 w-6' : 'bg-slate-100 w-6'
                }`} 
              />
            ))}
          </div>
        </div>

        <button 
          onClick={() => navigate('/')} 
          className="text-slate-400 p-3 hover:bg-pink-50 hover:text-pink-800 rounded-full transition-all group"
        >
          <X className="h-5 w-5 group-hover:rotate-90 transition-transform" strokeWidth={1.5} />
        </button>
      </div>

      {step === 1 && (
        <motion.div 
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          className="max-w-3xl mx-auto"
        >
          <div className="text-center mb-20">
            <h2 className="text-6xl font-serif text-pink-950 mb-6 tracking-tight leading-tight">
              Select your <span className="italic text-pink-600">indulgence</span>
            </h2>
            <div className="w-16 h-[1px] bg-pink-200 mx-auto mb-6" />
            <p className="text-slate-400 font-medium tracking-wide text-sm max-w-md mx-auto leading-relaxed">
              Every creation is balanced with artisanal precision and bespoke elegance. How can we serve you today?
            </p>
          </div>
          
          <div className="grid grid-cols-1 md:grid-cols-3 gap-8">
            {[
              { id: 'Cake', label: 'Bespoke Cake', sub: 'Artisanal Design', icon: Cake },
              { id: 'Pastries', label: 'Luxury Pastries', sub: 'Handmade Treats', icon: Cookie },
              { id: 'Both', label: 'Couture Pairing', sub: 'Ultimate Atelier', icons: [Cake, Cookie] }
            ].map((option, idx) => (
              <motion.button 
                key={option.id}
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: idx * 0.1 }}
                whileHover={{ y: -8, scale: 1.02 }}
                whileTap={{ scale: 0.98 }}
                onClick={() => {
                  setOrder(prev => ({ ...prev, category: option.id as OrderCategory }));
                  setStep(2);
                }}
                className={`relative p-12 rounded-[3.5rem] border transition-all flex flex-col items-center text-center group ${
                  order.category === option.id 
                    ? 'border-pink-300 bg-white shadow-[0_30px_60px_rgba(219,39,119,0.1)]' 
                    : 'border-slate-100 bg-white/40 hover:border-pink-200 hover:bg-white'
                }`}
              >
                <div className={`w-20 h-20 rounded-[2rem] flex items-center justify-center mb-8 transition-all duration-500 scale-110 ${
                  order.category === option.id 
                    ? 'bg-pink-600 text-white shadow-xl rotate-6' 
                    : 'bg-slate-50 text-slate-300 group-hover:bg-pink-50 group-hover:text-pink-400'
                }`}>
                  {option.icons ? (
                    <div className="flex gap-1">
                      {option.icons.map((Icon, i) => (
                        <Icon key={i} className="h-6 w-6" strokeWidth={1} />
                      ))}
                    </div>
                  ) : (
                    option.icon && <option.icon className="h-8 w-8" strokeWidth={1} />
                  )}
                </div>
                
                <h3 className="text-lg font-serif text-pink-950 mb-2 group-hover:text-pink-600 transition-colors">
                  {option.label}
                </h3>
                <p className="text-[10px] font-bold text-slate-300 uppercase tracking-[0.3em] group-hover:text-pink-300 transition-colors">
                  {option.sub}
                </p>

                {order.category === option.id && (
                  <motion.div 
                    layoutId="selection-ring"
                    className="absolute -inset-[2px] border-2 border-pink-500/20 rounded-[3.5rem] -z-10"
                  />
                )}
              </motion.button>
            ))}
          </div>
        </motion.div>
      )}

      {step === 2 && (
        <div className="animate-fadeIn max-w-3xl mx-auto">
          <div className="text-center mb-20">
            <h2 className="text-5xl font-serif text-pink-950 mb-4 tracking-tight">Logistic <span className="italic text-pink-600 font-light">&</span> Details</h2>
            <div className="w-12 h-[1px] bg-pink-100 mx-auto mb-6" />
            <p className="text-sm text-slate-400 font-medium tracking-wide max-w-sm mx-auto">Select your preferred fulfillment method and event timeline.</p>
          </div>
          
          <div className="grid grid-cols-2 gap-8 mb-16">
            <button 
              onClick={() => setOrder(prev => ({ ...prev, fulfillmentType: 'Collection' }))}
              className={`p-10 rounded-[3rem] border transition-all flex flex-col items-center gap-4 group ${order.fulfillmentType === 'Collection' ? 'border-pink-300 bg-white shadow-xl shadow-pink-100/10' : 'border-slate-100 bg-white/40 hover:border-pink-200 hover:bg-white'}`}
            >
              <div className={`w-16 h-16 rounded-2xl flex items-center justify-center transition-all duration-500 ${order.fulfillmentType === 'Collection' ? 'bg-pink-600 text-white shadow-lg rotate-3' : 'bg-slate-50 text-slate-300 group-hover:bg-pink-50 group-hover:text-pink-400'}`}>
                <Store className="h-6 w-6" strokeWidth={1.5} />
              </div>
              <div className="text-[10px] font-black uppercase tracking-[0.3em] text-slate-800">Atelier Collection</div>
              <div className="text-[9px] text-pink-500 font-bold uppercase tracking-[0.2em] opacity-60">Hand-over</div>
            </button>
            <button 
              onClick={() => setOrder(prev => ({ ...prev, fulfillmentType: 'Delivery' }))}
              className={`p-10 rounded-[3rem] border transition-all flex flex-col items-center gap-4 group ${order.fulfillmentType === 'Delivery' ? 'border-pink-300 bg-white shadow-xl shadow-pink-100/10' : 'border-slate-100 bg-white/40 hover:border-pink-200 hover:bg-white'}`}
            >
              <div className={`w-16 h-16 rounded-2xl flex items-center justify-center transition-all duration-500 ${order.fulfillmentType === 'Delivery' ? 'bg-pink-600 text-white shadow-lg -rotate-3' : 'bg-slate-50 text-slate-300 group-hover:bg-pink-50 group-hover:text-pink-400'}`}>
                <Truck className="h-6 w-6" strokeWidth={1.5} />
              </div>
              <div className="text-[10px] font-black uppercase tracking-[0.3em] text-slate-800">White-Glove Delivery</div>
              <div className="text-[9px] text-pink-500 font-bold uppercase tracking-[0.2em] opacity-60">Bespoke Quote</div>
            </button>
          </div>

          {order.fulfillmentType === 'Collection' ? (
            <div className="bg-pink-50/20 p-10 rounded-[2.5rem] mb-12 border border-pink-100/50 backdrop-blur-sm">
              <p className="text-[10px] font-bold text-pink-400 mb-4 uppercase tracking-[0.4em]">Atelier Address</p>
              <p className="text-base text-pink-950 font-serif leading-relaxed italic">{getOwnerSettings().pickupAddress || PICKUP_ADDRESS}</p>
            </div>
          ) : (
            <div className="space-y-10 mb-12">
              <div>
                <label className="block text-[10px] font-bold text-slate-400 mb-4 uppercase tracking-[0.4em]">Delivery Postcode</label>
                <div className="relative">
                  <input 
                    type="text" 
                    placeholder="e.g. TA21 9RH"
                    className={`w-full p-6 bg-white/40 rounded-2xl border-2 transition-all focus:bg-white outline-none uppercase font-bold text-slate-800 tracking-[0.2em] text-lg ${distanceLoading ? 'animate-pulse border-pink-100' : 'border-slate-100 focus:border-pink-300'}`}
                    value={order.postcode}
                    onChange={e => handlePostcodeChange(e.target.value)}
                  />
                  {distanceLoading && (
                    <div className="absolute right-6 top-1/2 -translate-y-1/2 text-[10px] font-bold text-pink-500 animate-pulse tracking-[0.3em]">
                      CALCULATING...
                    </div>
                  )}
                </div>
                {!isPostcodeValid() && order.postcode && !distanceLoading && (
                  <p className="text-rose-400 text-[10px] font-bold mt-4 uppercase tracking-[0.2em]">Invalid UK postcode.</p>
                )}
                {calculatedDistance !== null && !distanceLoading && (
                  <div className="mt-6 flex items-center justify-between p-6 bg-pink-50/30 rounded-2xl border border-pink-100/50">
                    <div>
                      <span className="text-[10px] font-bold text-pink-400 uppercase tracking-[0.3em] block mb-2">Estimated Distance</span>
                      <span className="text-base font-bold text-pink-950">{(calculatedDistance || 0).toFixed(1)} miles from studio</span>
                    </div>
                  </div>
                )}
              </div>
              <div>
                <label className="block text-[10px] font-bold text-slate-400 mb-4 uppercase tracking-[0.4em]">Street Address</label>
                <input 
                  type="text" 
                  placeholder="Full delivery address..."
                  className="w-full p-6 bg-white/40 rounded-2xl border-2 border-slate-100 focus:border-pink-300 focus:bg-white outline-none transition-all font-medium text-lg"
                  value={order.address}
                  onChange={e => setOrder(prev => ({ ...prev, address: e.target.value }))}
                />
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
            <div>
              <label className="block text-[10px] font-bold text-slate-400 mb-4 uppercase tracking-[0.4em]">Event Date</label>
              <input 
                type="date" 
                className="w-full p-6 bg-white/40 rounded-2xl border-2 border-slate-100 focus:border-pink-300 focus:bg-white outline-none transition-all font-bold text-slate-800 text-lg"
                value={order.deliveryDate}
                onChange={e => setOrder(prev => ({ ...prev, deliveryDate: e.target.value }))}
              />
            </div>
            <div>
              <label className="block text-[10px] font-bold text-slate-400 mb-4 uppercase tracking-[0.4em]">Arrival Window</label>
              <div className="relative">
                <select 
                  className="w-full p-6 bg-white/40 rounded-2xl border-2 border-slate-100 focus:border-pink-300 focus:bg-white outline-none transition-all font-bold text-slate-800 appearance-none text-lg"
                  value={order.deliveryTimeSlot}
                  onChange={e => setOrder(prev => ({ ...prev, deliveryTimeSlot: e.target.value }))}
                >
                  <option value="">Select Window</option>
                  <option value="Morning">Morning (9am - 12pm)</option>
                  <option value="Afternoon">Afternoon (1pm - 5pm)</option>
                  <option value="Night">Evening (6pm - 8pm)</option>
                </select>
                <div className="absolute right-6 top-1/2 -translate-y-1/2 pointer-events-none text-slate-400">
                  <ChevronDown className="h-6 w-6" strokeWidth={2} />
                </div>
              </div>
            </div>
          </div>

          <motion.button 
            whileHover={{ scale: 1.01, y: -2 }}
            whileTap={{ scale: 0.99 }}
            disabled={!order.deliveryDate || !order.deliveryTimeSlot || !isPostcodeValid() || distanceLoading}
            onClick={() => {
              if (order.category === 'Cake' || order.category === 'Both') {
                setStep(3);
              } else {
                setStep(4);
              }
            }}
            className="w-full bg-pink-700 text-white py-7 rounded-full mt-16 font-bold text-sm tracking-[0.3em] disabled:opacity-30 transition-all shadow-2xl shadow-pink-200/40 uppercase border border-white/20"
          >
            {order.category === 'Cake' || order.category === 'Both' ? 'Continue to Design' : 'Continue to Selection'}
          </motion.button>
        </div>
      )}

      {step === 3 && (order.category === 'Cake' || order.category === 'Both') && (
        <div className="animate-fadeIn max-w-3xl mx-auto">
          <div className="text-center mb-20">
            <h2 className="text-5xl font-serif text-pink-950 mb-4 tracking-tight">Cake <span className="italic text-pink-600 font-light">Artistry</span></h2>
            <div className="w-12 h-[1px] bg-pink-100 mx-auto mb-6" />
            <p className="text-sm text-slate-400 font-medium tracking-wide max-w-sm mx-auto">Define the bespoke aesthetics and flavor palette for your masterpiece.</p>
          </div>
          
          <div className="space-y-12">
            {/* ... existing cake design fields ... */}
              <div className="bg-pink-50/20 p-10 rounded-[3rem] border border-pink-100/50 backdrop-blur-sm">
                <h3 className="text-[11px] font-bold text-pink-950 mb-3 uppercase tracking-[0.4em] flex items-center gap-3">
                  Visual Inspiration
                </h3>
                <p className="text-[11px] text-slate-400 mb-10 font-medium">Reference our curated gallery or upload your own vision.</p>
                
                <a 
                  href={getOwnerSettings().instagramUrl || INSTAGRAM_URL} 
                  target="_blank" 
                  rel="noopener noreferrer"
                  className="inline-flex items-center justify-center w-full py-6 px-10 rounded-2xl bg-slate-900 text-white font-bold text-[11px] tracking-[0.4em] mb-10 shadow-2xl hover:bg-slate-800 transition-all uppercase"
                >
                  Browse @Christoscakes_events
                </a>

                <div className="space-y-8">
                  <div>
                    <label className="block text-[10px] font-bold text-slate-400 mb-4 uppercase tracking-[0.3em]">Instagram Reference Link</label>
                    <input 
                      type="url" 
                      placeholder="Paste URL here..."
                      className="w-full p-6 bg-white rounded-2xl border border-slate-100 text-sm focus:ring-8 focus:ring-pink-50 outline-none transition-all font-medium"
                      value={order.inspirationLink || ''}
                      onChange={e => setOrder(prev => ({ ...prev, inspirationLink: e.target.value }))}
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold text-slate-400 mb-4 uppercase tracking-[0.3em]">Upload Reference Image</label>
                    <div 
                      onClick={() => fileInputRef.current?.click()}
                      className="w-full min-h-[200px] p-10 bg-white/60 border-2 border-dashed border-pink-100 rounded-[2.5rem] flex flex-col items-center justify-center cursor-pointer hover:border-pink-300 hover:bg-white transition-all group shadow-inner"
                    >
                      {order.inspirationImage ? (
                        <div className="relative w-full rounded-3xl overflow-hidden shadow-2xl">
                          <img src={order.inspirationImage} alt="Preview" className="w-full h-auto block object-contain max-h-[400px]" />
                          <button 
                            onClick={(e) => { e.stopPropagation(); setOrder(prev => ({ ...prev, inspirationImage: undefined })) }}
                            className="absolute top-6 right-6 bg-slate-900/90 backdrop-blur-md text-white p-3 rounded-full shadow-2xl hover:bg-rose-600 transition-colors"
                          >
                            <X className="h-5 w-5" />
                          </button>
                        </div>
                      ) : (
                        <>
                          <div className="w-16 h-16 rounded-full bg-pink-50 flex items-center justify-center mb-6 group-hover:scale-110 transition-transform duration-700 border border-pink-100">
                            <ImageIcon className="h-8 w-8 text-pink-300 group-hover:text-pink-500" strokeWidth={1.5} />
                          </div>
                          <span className="text-[11px] text-slate-400 font-bold uppercase tracking-[0.3em]">Select from your device</span>
                        </>
                      )}
                    </div>
                    <input 
                      type="file" 
                      accept="image/*" 
                      className="hidden" 
                      ref={fileInputRef}
                      onChange={handleImageUpload}
                    />
                  </div>
                </div>
              </div>

              <div>
                <label className="block text-[10px] font-bold text-slate-400 mb-4 uppercase tracking-[0.4em]">Flavor Palette & Dietary</label>
                <textarea 
                  placeholder="Describe your desired flavors, fillings, and any dietary requirements..."
                  className="w-full p-8 bg-white/40 rounded-[2.5rem] border-2 border-slate-100 focus:border-pink-300 focus:bg-white outline-none transition-all h-48 text-base font-medium leading-relaxed shadow-inner"
                  value={order.flavor}
                  onChange={e => setOrder(prev => ({ ...prev, flavor: e.target.value }))}
                />
              </div>

              <div>
                <label className="block text-[10px] font-bold text-slate-400 mb-5 uppercase tracking-[0.4em]">Select Tier / Size</label>
                <div className="grid grid-cols-2 gap-6">
                  {SIZES.map(s => (
                    <button 
                      key={s.label}
                      onClick={() => setOrder(prev => ({ ...prev, size: s.label }))}
                      className={`p-8 rounded-3xl border-2 text-left transition-all ${order.size === s.label ? 'border-pink-500 bg-pink-50/40 shadow-2xl shadow-pink-200/10' : 'border-slate-100 bg-white/40 hover:border-pink-200'}`}
                    >
                      <div className="text-[11px] font-bold uppercase tracking-[0.3em] text-slate-800">{s.label}</div>
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-8">
                <div>
                  <label className="block text-[10px] font-bold text-slate-400 mb-4 uppercase tracking-[0.4em]">Number of Tiers</label>
                  <div className="flex items-center gap-6">
                    {[1, 2, 3, 4].map(t => (
                      <button 
                        key={t}
                        onClick={() => setOrder(prev => ({ ...prev, numberOfTiers: t }))}
                        className={`w-14 h-14 rounded-2xl border-2 flex items-center justify-center transition-all font-bold ${order.numberOfTiers === t ? 'border-pink-500 bg-pink-50 text-pink-600 shadow-lg' : 'border-slate-100 bg-white/40 text-slate-400 hover:border-pink-200'}`}
                      >
                        {t}
                      </button>
                    ))}
                  </div>
                </div>

                {order.numberOfTiers && order.numberOfTiers > 1 && (
                  <motion.div 
                    initial={{ opacity: 0, height: 0 }}
                    animate={{ opacity: 1, height: 'auto' }}
                    className="overflow-hidden"
                  >
                    <label className="block text-[10px] font-bold text-slate-400 mb-4 uppercase tracking-[0.4em]">Tier Arrangement Details</label>
                    <textarea 
                      placeholder="e.g. 3 tiers: base 10&quot;, middle 8&quot;, top 6&quot;"
                      className="w-full p-6 bg-white/40 rounded-2xl border-2 border-slate-100 focus:border-pink-300 focus:bg-white outline-none transition-all h-24 text-sm font-medium leading-relaxed"
                      value={order.tierArrangement || ''}
                      onChange={e => setOrder(prev => ({ ...prev, tierArrangement: e.target.value }))}
                    />
                  </motion.div>
                )}
              </div>

              <div>
                <div className="flex justify-between items-center mb-4">
                  <label className="block text-[10px] font-bold text-slate-400 uppercase tracking-[0.4em]">Calligraphy / Message</label>
                  <button 
                    onClick={handleAiHelp}
                    disabled={loading}
                    className="text-[10px] font-bold text-pink-600 flex items-center gap-3 hover:text-pink-800 transition-colors uppercase tracking-[0.3em]"
                  >
                    {loading ? 'Generating...' : 'Message Help'}
                  </button>
                </div>
                <textarea 
                  placeholder="Message to be written on the cake..."
                  className="w-full p-8 bg-white/40 rounded-[2.5rem] border-2 border-slate-100 focus:border-pink-300 focus:bg-white outline-none transition-all h-40 text-base font-medium leading-relaxed shadow-inner"
                  value={order.messageOnCake}
                  onChange={e => setOrder(prev => ({ ...prev, messageOnCake: e.target.value }))}
                />
                {aiSuggestions.length > 0 && (
                  <div className="mt-8 flex flex-wrap gap-4">
                    {aiSuggestions.map((s, i) => (
                      <button 
                        key={i} 
                        onClick={() => setOrder(prev => ({ ...prev, messageOnCake: s }))}
                        className="text-[10px] font-bold uppercase tracking-[0.3em] bg-pink-50 text-pink-700 px-6 py-3 rounded-full border border-pink-100 hover:bg-pink-100 transition-all shadow-sm"
                      >
                        {s}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>

            {order.category === 'Cake' && (
              <div className="mt-16 p-10 bg-pink-50/30 rounded-[3rem] border border-pink-100/50 text-center">
                <p className="text-lg font-serif text-pink-950 mb-6 italic">Would you like to add some luxury pastries to your order?</p>
                <div className="flex gap-4 justify-center">
                  <button 
                    onClick={() => {
                      setOrder(prev => ({ ...prev, category: 'Both' }));
                      setStep(4);
                    }}
                    className="px-8 py-4 bg-pink-600 text-white rounded-full font-bold text-[10px] tracking-widest uppercase hover:bg-pink-700 transition-all"
                  >
                    Yes, Add Pastries
                  </button>
                  <button 
                    onClick={() => setStep(5)}
                    className="px-8 py-4 bg-white text-slate-400 rounded-full font-bold text-[10px] tracking-widest uppercase border border-slate-100 hover:bg-slate-50 transition-all"
                  >
                    No, Just Cake
                  </button>
                </div>
              </div>
            )}

            {order.category === 'Both' && (
              <motion.button 
                whileHover={{ scale: 1.01, y: -2 }}
                whileTap={{ scale: 0.99 }}
                onClick={() => setStep(4)}
                className="w-full bg-pink-700 text-white py-7 rounded-full mt-16 font-bold text-sm tracking-[0.3em] shadow-2xl shadow-pink-200/40 uppercase border border-white/20 transition-all"
              >
                Continue to Pastries
              </motion.button>
            )}
        </div>
      )}

      {step === 4 && (order.category === 'Pastries' || order.category === 'Both') && (
        <div className="animate-fadeIn max-w-4xl mx-auto">
          <div className="text-center mb-14">
            <h2 className="text-5xl font-serif text-pink-950 mb-4 tracking-tight">Luxury <span className="italic text-pink-600 font-light">Treats</span></h2>
            <div className="w-12 h-[1px] bg-pink-100 mx-auto mb-6" />
            <p className="text-sm text-slate-400 font-medium tracking-wide max-w-md mx-auto">
              Choose by standard pack or switch to <span className="text-pink-700 font-semibold">Custom Snack Qty</span> to input the exact number of snacks and price.
            </p>
          </div>
          
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              {pastries.map((pastry: any) => {
                const selected = order.pastries?.find(p => p.id === pastry.id);
                const quantity = selected?.quantity || 0;
                const packSize = extractPackSize(pastry.name);
                const hasPackOption = Number(pastry.price || 0) > 0 && packSize !== null;
                const currentMode: 'pack' | 'custom' =
                  selected?.orderMode ||
                  pastryModes[pastry.id] ||
                  (hasPackOption ? 'pack' : 'custom');
                const defaultUnit = getDefaultUnitPrice(pastry, currentMode);
                const displayedPrice =
                  priceDrafts[pastry.id] !== undefined
                    ? priceDrafts[pastry.id]
                    : selected?.isCustomPrice
                    ? String(selected.totalPrice ?? '')
                    : quantity > 0 && defaultUnit > 0
                    ? String(Number((defaultUnit * quantity).toFixed(2)))
                    : '';
                const numericDisplayedPrice = parseFloat(displayedPrice) || 0;
                const unitPreview = quantity > 0 && numericDisplayedPrice > 0
                  ? numericDisplayedPrice / quantity
                  : 0;
                const isActive = quantity > 0 || (selected?.totalPrice || 0) > 0;
                
                return (
                  <div 
                    key={pastry.id}
                    className={`p-7 rounded-[2rem] border-2 transition-all flex flex-col justify-between gap-5 group ${isActive ? 'border-pink-500 bg-pink-50/25 shadow-xl shadow-pink-200/15' : 'border-slate-100 bg-white/60 hover:border-pink-200'}`}
                  >
                    {/* Header: Name + Mode Choice */}
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex-1 min-w-0">
                        <h3 className="text-xl font-serif text-pink-950 leading-snug mb-1">{pastry.name}</h3>
                        <p className="text-[10px] text-slate-400 uppercase tracking-widest font-bold leading-relaxed">{pastry.description}</p>
                        {Number(pastry.price || 0) > 0 ? (
                          <p className="text-xs font-bold text-pink-600 mt-1.5">
                            {currentMode === 'pack'
                              ? `£${Number(pastry.price).toFixed(2)} per pack${packSize ? ` (${packSize} pcs)` : ''}`
                              : `£${defaultUnit.toFixed(2)} per snack (or enter custom price)`}
                          </p>
                        ) : (
                          <p className="text-xs font-bold text-pink-600 mt-1.5">
                            Enter snack quantity &amp; price
                          </p>
                        )}
                      </div>

                      {hasPackOption && (
                        <div className="inline-flex bg-slate-100 p-1 rounded-xl shrink-0 border border-slate-200/70">
                          <button
                            type="button"
                            onClick={() => handlePastryModeChange(pastry, 'pack')}
                            className={`px-2.5 py-1.5 rounded-lg text-[9px] font-black uppercase tracking-wider transition-all cursor-pointer ${
                              currentMode === 'pack'
                                ? 'bg-white text-pink-700 shadow-sm'
                                : 'text-slate-400 hover:text-slate-700'
                            }`}
                          >
                            By Pack
                          </button>
                          <button
                            type="button"
                            onClick={() => handlePastryModeChange(pastry, 'custom')}
                            className={`px-2.5 py-1.5 rounded-lg text-[9px] font-black uppercase tracking-wider transition-all cursor-pointer ${
                              currentMode === 'custom'
                                ? 'bg-pink-600 text-white shadow-sm'
                                : 'text-slate-400 hover:text-slate-700'
                            }`}
                          >
                            Custom Qty
                          </button>
                        </div>
                      )}
                    </div>

                    {/* Controls: Snack Quantity Input + Price Input Space */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-4 border-t border-pink-100/60">
                      {/* Quantity / Number of Snacks */}
                      <div>
                        <label className="block text-[9px] font-black text-slate-400 uppercase tracking-widest mb-1.5">
                          {currentMode === 'custom' || !hasPackOption ? 'No. of Snacks' : 'No. of Packs'}
                        </label>
                        <div className="flex items-center justify-between bg-white rounded-xl p-1 shadow-sm border border-slate-200 focus-within:border-pink-400 transition-colors">
                          <button 
                            type="button"
                            onClick={() => handlePastryQuantity(pastry, -1)}
                            className="w-9 h-9 rounded-lg flex items-center justify-center text-slate-400 hover:bg-pink-50 hover:text-pink-600 transition-all cursor-pointer shrink-0"
                            aria-label="Decrease quantity"
                          >
                            <Minus className="h-4 w-4" strokeWidth={2.5} />
                          </button>
                          <input 
                            type="number"
                            min="0"
                            value={quantity === 0 ? '' : quantity}
                            onChange={(e) => setPastryQuantity(pastry, e.target.value)}
                            className="w-full min-w-[3rem] text-center font-bold text-slate-800 tabular-nums bg-transparent border-none outline-none focus:ring-0 text-sm"
                            placeholder="0"
                          />
                          <button 
                            type="button"
                            onClick={() => handlePastryQuantity(pastry, 1)}
                            className="w-9 h-9 rounded-lg flex items-center justify-center text-slate-400 hover:bg-pink-50 hover:text-pink-600 transition-all cursor-pointer shrink-0"
                            aria-label="Increase quantity"
                          >
                            <Plus className="h-4 w-4" strokeWidth={2.5} />
                          </button>
                        </div>
                      </div>

                      {/* Space for Price */}
                      <div>
                        <div className="flex items-center justify-between mb-1.5">
                          <label className="block text-[9px] font-black text-slate-400 uppercase tracking-widest">
                            Price (£)
                          </label>
                          {selected?.isCustomPrice && Number(pastry.price || 0) > 0 && (
                            <button
                              type="button"
                              onClick={() => resetPastryPrice(pastry)}
                              className="text-[9px] font-bold text-pink-600 hover:underline cursor-pointer"
                            >
                              Reset
                            </button>
                          )}
                        </div>
                        <div className="flex items-center bg-white rounded-xl px-3 h-[46px] shadow-sm border border-slate-200 focus-within:border-pink-400 transition-colors">
                          <span className="text-sm font-bold text-pink-600 mr-1.5 select-none">£</span>
                          <input
                            type="number"
                            min="0"
                            step="0.01"
                            value={displayedPrice}
                            onChange={(e) => setPastryPrice(pastry, e.target.value)}
                            className="w-full font-bold text-slate-800 tabular-nums bg-transparent border-none outline-none focus:ring-0 text-sm"
                            placeholder="0.00"
                          />
                        </div>
                        {unitPreview > 0 && (
                          <p className="text-[10px] font-semibold text-slate-400 mt-1">
                            £{unitPreview.toFixed(2)} per {currentMode === 'custom' || !hasPackOption ? 'snack' : 'pack'}
                          </p>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}

              {/* Custom added snacks (not in preset list) */}
              {(order.pastries || [])
                .filter(p => p.id.startsWith('custom_'))
                .map(customItem => (
                  <div
                    key={customItem.id}
                    className="p-7 rounded-[2rem] border-2 border-pink-500 bg-pink-50/25 shadow-xl shadow-pink-200/15 flex flex-col justify-between gap-4"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <h3 className="text-xl font-serif text-pink-950">{customItem.name}</h3>
                        <p className="text-[10px] text-pink-600 uppercase tracking-widest font-bold mt-1">
                          Custom Snack Selection
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleRemovePastryItem(customItem.id)}
                        className="p-2 rounded-xl text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition-colors cursor-pointer"
                        title="Remove custom snack"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                    <div className="grid grid-cols-2 gap-3 pt-3 border-t border-pink-100/60">
                      <div className="bg-white rounded-xl px-3 py-2.5 border border-slate-200">
                        <span className="block text-[9px] font-black text-slate-400 uppercase tracking-widest">No. of Snacks</span>
                        <span className="text-sm font-bold text-slate-800">{customItem.quantity}</span>
                      </div>
                      <div className="bg-white rounded-xl px-3 py-2.5 border border-slate-200">
                        <span className="block text-[9px] font-black text-slate-400 uppercase tracking-widest">Price (£)</span>
                        <span className="text-sm font-bold text-pink-700">£{(customItem.totalPrice || 0).toFixed(2)}</span>
                      </div>
                    </div>
                  </div>
                ))}
            </div>

          {/* Add Custom Snack Box */}
          <div className="mt-8 p-7 rounded-[2rem] border-2 border-dashed border-pink-200 bg-white/50">
            <p className="text-[10px] font-black text-pink-700 uppercase tracking-[0.25em] mb-4">
              + Add Another Snack (Custom Quantity &amp; Price)
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 items-end">
              <div className="sm:col-span-2">
                <label className="block text-[9px] font-black text-slate-400 uppercase tracking-widest mb-1.5">
                  Snack Name
                </label>
                <input
                  type="text"
                  placeholder="e.g. Chin Chin, Spring Rolls, Mini Cupcakes..."
                  value={customSnackName}
                  onChange={e => setCustomSnackName(e.target.value)}
                  className="w-full h-[46px] px-4 rounded-xl bg-white border border-slate-200 focus:border-pink-400 outline-none text-sm font-medium text-slate-800"
                />
              </div>
              <div>
                <label className="block text-[9px] font-black text-slate-400 uppercase tracking-widest mb-1.5">
                  No. of Snacks
                </label>
                <input
                  type="number"
                  min="1"
                  placeholder="e.g. 40"
                  value={customSnackQty}
                  onChange={e => setCustomSnackQty(e.target.value)}
                  className="w-full h-[46px] px-4 rounded-xl bg-white border border-slate-200 focus:border-pink-400 outline-none text-sm font-bold text-slate-800"
                />
              </div>
              <div>
                <label className="block text-[9px] font-black text-slate-400 uppercase tracking-widest mb-1.5">
                  Price (£)
                </label>
                <div className="flex items-center gap-2">
                  <div className="flex items-center bg-white rounded-xl px-3 h-[46px] border border-slate-200 focus-within:border-pink-400 flex-1">
                    <span className="text-sm font-bold text-pink-600 mr-1">£</span>
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      placeholder="0.00"
                      value={customSnackPrice}
                      onChange={e => setCustomSnackPrice(e.target.value)}
                      className="w-full bg-transparent outline-none text-sm font-bold text-slate-800"
                    />
                  </div>
                  <button
                    type="button"
                    disabled={!customSnackName.trim()}
                    onClick={handleAddCustomSnack}
                    className="h-[46px] px-4 bg-pink-600 text-white rounded-xl font-black text-[10px] uppercase tracking-wider hover:bg-pink-700 disabled:opacity-40 transition-all cursor-pointer shrink-0"
                  >
                    Add
                  </button>
                </div>
              </div>
            </div>
          </div>

          {(calculatePastryTotal() > 0 || (order.pastries && order.pastries.some(p => p.quantity > 0))) && (
            <motion.div 
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              className="mt-10 p-8 rounded-[2.5rem] bg-pink-50/50 border border-pink-100 flex items-center justify-between"
            >
              <div>
                <p className="text-[10px] font-bold text-pink-400 uppercase tracking-[0.4em] mb-1">Snacks &amp; Pastries Total</p>
                <p className="text-3xl font-serif text-pink-950 italic">£{(calculatePastryTotal() || 0).toFixed(2)}</p>
              </div>
              <div className="text-right">
                <p className="text-[10px] font-bold text-slate-400 uppercase tracking-[0.2em]">
                  {(order.pastries || []).filter(p => p.quantity > 0 || (p.totalPrice || 0) > 0).length} item(s) selected
                </p>
                <p className="text-[10px] font-bold text-slate-400 uppercase tracking-[0.2em]">Excluding delivery</p>
              </div>
            </motion.div>
          )}

          {order.category === 'Pastries' && (
            <div className="mt-12 p-10 bg-pink-50/30 rounded-[3rem] border border-pink-100/50 text-center">
              <p className="text-lg font-serif text-pink-950 mb-6 italic">Would you like to add a bespoke luxury cake to your order?</p>
              <div className="flex flex-wrap gap-4 justify-center">
                <button 
                  onClick={() => {
                    setOrder(prev => ({ ...prev, category: 'Both' }));
                    setStep(2);
                  }}
                  className="px-8 py-4 bg-white text-pink-700 border border-pink-200 rounded-full font-bold text-[10px] tracking-widest uppercase hover:bg-pink-50 transition-all cursor-pointer"
                >
                  Yes, Design a Cake
                </button>
                <button 
                  onClick={() => setStep(5)}
                  className="px-8 py-4 bg-pink-600 text-white rounded-full font-bold text-[10px] tracking-widest uppercase hover:bg-pink-700 transition-all shadow-lg cursor-pointer"
                >
                  Continue to Review &rarr;
                </button>
              </div>
            </div>
          )}

          {order.category === 'Both' && (
            <motion.button 
              whileHover={{ scale: 1.01, y: -2 }}
              whileTap={{ scale: 0.99 }}
              disabled={!order.pastries || order.pastries.filter(p => p.quantity > 0 || (p.totalPrice || 0) > 0).length === 0}
              onClick={() => setStep(5)}
              className="w-full bg-pink-700 text-white py-7 rounded-full mt-12 font-bold text-sm tracking-[0.3em] shadow-2xl shadow-pink-200/40 uppercase border border-white/20 disabled:opacity-30 transition-all cursor-pointer"
            >
              Continue to Review
            </motion.button>
          )}
        </div>
      )}

      {step === 5 && (
        <div className="animate-fadeIn max-w-3xl mx-auto">
          <div className="mb-20">
            <h2 className="text-5xl font-serif text-pink-950 mb-4 tracking-tight">Review & Finalize</h2>
            <p className="text-sm text-slate-400 font-medium tracking-wide">Verify your bespoke selection before sending to our atelier.</p>
          </div>
          
          <div className="space-y-12">
            <div className="bg-pink-50/20 p-10 rounded-[3rem] border border-pink-100/50 backdrop-blur-sm">
              <h3 className="text-[11px] font-bold text-pink-950 mb-8 uppercase tracking-[0.4em]">Client Profile</h3>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-10">
                <div className="md:col-span-2">
                  <label className="block text-[10px] font-bold text-slate-400 mb-4 uppercase tracking-[0.3em]">Full Name</label>
                  <input 
                    type="text" 
                    placeholder="Your Name"
                    className="w-full bg-transparent border-b-2 border-pink-100 p-4 text-lg font-serif italic outline-none focus:border-pink-500 transition-all text-pink-950 placeholder:text-slate-300"
                    value={order.customerName || ''}
                    onChange={e => setOrder(prev => ({ ...prev, customerName: e.target.value }))}
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-bold text-slate-400 mb-4 uppercase tracking-[0.3em]">Contact Email</label>
                  <input 
                    type="email" 
                    placeholder="Email Address"
                    className="w-full bg-transparent border-b-2 border-pink-100 p-4 text-lg font-serif italic outline-none focus:border-pink-500 transition-all text-pink-950 placeholder:text-slate-300"
                    value={order.email || ''}
                    onChange={e => setOrder(prev => ({ ...prev, email: e.target.value }))}
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-bold text-slate-400 mb-4 uppercase tracking-[0.3em]">Mobile Number</label>
                  <input 
                    type="tel" 
                    placeholder="Phone Number"
                    className="w-full bg-transparent border-b-2 border-pink-100 p-4 text-lg font-serif italic outline-none focus:border-pink-500 transition-all text-pink-950 placeholder:text-slate-300"
                    value={order.phone || ''}
                    onChange={e => setOrder(prev => ({ ...prev, phone: e.target.value }))}
                  />
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-12">
              <div className="space-y-8">
                <h3 className="text-[11px] font-bold text-pink-950 uppercase tracking-[0.4em] mb-6">Specifications</h3>
                <div className="space-y-6">
                  {(order.category === 'Cake' || order.category === 'Both') && (
                    <div className="space-y-4 pb-6 border-b border-pink-100">
                      <p className="text-[10px] font-black text-pink-600 uppercase tracking-widest mb-4">Bespoke Cake</p>
                      <div className="flex justify-between items-center py-4 border-b border-pink-50">
                        <span className="text-[10px] font-bold text-slate-400 uppercase tracking-[0.2em]">Flavor</span>
                        <span className="text-sm font-bold text-pink-900 text-right max-w-[200px] truncate">{order.flavor || 'Not specified'}</span>
                      </div>
                      <div className="flex justify-between items-center py-4 border-b border-pink-50">
                        <span className="text-[10px] font-bold text-slate-400 uppercase tracking-[0.2em]">Size</span>
                        <span className="text-sm font-bold text-pink-900">{order.size}</span>
                      </div>
                      {order.numberOfTiers && order.numberOfTiers > 1 && (
                        <>
                          <div className="flex justify-between items-center py-4 border-b border-pink-50">
                            <span className="text-[10px] font-bold text-slate-400 uppercase tracking-[0.2em]">Tiers</span>
                            <span className="text-sm font-bold text-pink-900">{order.numberOfTiers} Tiers</span>
                          </div>
                          {order.tierArrangement && (
                            <div className="flex justify-between items-center py-4 border-b border-pink-50">
                              <span className="text-[10px] font-bold text-slate-400 uppercase tracking-[0.2em]">Arrangement</span>
                              <span className="text-sm font-bold text-pink-900 text-right max-w-[200px] truncate">{order.tierArrangement}</span>
                            </div>
                          )}
                        </>
                      )}
                      <div className="flex justify-between items-center py-4 border-b border-pink-50">
                        <span className="text-[10px] font-bold text-slate-400 uppercase tracking-[0.2em]">Message</span>
                        <span className="text-sm font-bold text-pink-900 italic">"{order.messageOnCake || 'None'}"</span>
                      </div>
                    </div>
                  )}
                  
                  {(order.category === 'Pastries' || order.category === 'Both') && (
                    <div className="space-y-4">
                      <p className="text-[10px] font-black text-pink-600 uppercase tracking-widest mb-4">Luxury Pastries &amp; Snacks</p>
                      {order.pastries?.filter(p => (p.quantity || 0) > 0 || (p.totalPrice || 0) > 0).map(pastry => {
                        const linePrice = getPastryItemTotal(pastry);
                        return (
                          <div key={pastry.id} className="flex justify-between items-center py-4 border-b border-pink-50 gap-4">
                            <div>
                              <span className="text-[10px] font-bold text-slate-500 uppercase tracking-[0.15em] block">{pastry.name}</span>
                              <span className="text-xs font-semibold text-pink-700">
                                {pastry.quantity} {pastry.orderMode === 'custom' ? 'snack(s)' : 'pack(s)'}
                              </span>
                            </div>
                            <span className="text-sm font-bold text-pink-900">
                              {linePrice > 0 ? `£${linePrice.toFixed(2)}` : `x${pastry.quantity}`}
                            </span>
                          </div>
                        );
                      })}
                      {(!order.pastries || order.pastries.filter(p => (p.quantity || 0) > 0 || (p.totalPrice || 0) > 0).length === 0) && (
                        <p className="text-sm text-slate-400 italic">No pastries selected</p>
                      )}
                    </div>
                  )}
                </div>
              </div>

              <div className="space-y-8">
                <h3 className="text-[11px] font-bold text-pink-950 uppercase tracking-[0.4em] mb-6">Logistics</h3>
                <div className="space-y-6">
                  <div className="flex justify-between items-center py-4 border-b border-pink-50">
                    <span className="text-[10px] font-bold text-slate-400 uppercase tracking-[0.2em]">Method</span>
                    <span className="text-sm font-bold text-pink-900">{order.fulfillmentType}</span>
                  </div>
                  <div className="flex justify-between items-center py-4 border-b border-pink-50">
                    <span className="text-[10px] font-bold text-slate-400 uppercase tracking-[0.2em]">Date</span>
                    <span className="text-sm font-bold text-pink-900">{order.deliveryDate}</span>
                  </div>
                  <div className="flex justify-between items-center py-4 border-b border-pink-50">
                    <span className="text-[10px] font-bold text-slate-400 uppercase tracking-[0.2em]">Window</span>
                    <span className="text-sm font-bold text-pink-900">{order.deliveryTimeSlot}</span>
                  </div>
                </div>
              </div>
            </div>

            <div className="bg-gradient-to-br from-pink-950 to-rose-950 p-12 rounded-[3rem] text-center border border-white/10 shadow-[0_30px_70px_rgba(28,25,23,0.12)]">
              <p className="text-[10px] font-mono font-bold text-pink-300 mb-6 uppercase tracking-[0.5em]">Bespoke Order Estimate</p>
              {order.category === 'Pastries' ? (
                <>
                  <p className="text-5xl font-mono font-medium text-white tracking-tight">£{(calculatePastryTotal() || 0).toFixed(2)}</p>
                  <p className="text-[9px] font-mono text-pink-200/60 mt-6 tracking-widest uppercase">Subject to logistics & white-glove delivery fee</p>
                </>
              ) : order.category === 'Both' ? (
                <>
                  <p className="text-5xl font-mono font-medium text-white tracking-tight">£{(calculatePastryTotal() || 0).toFixed(2)}<span className="text-xl font-light text-pink-300 font-serif lowercase"> + cake design quote</span></p>
                  <p className="text-[9px] font-mono text-pink-200/60 mt-6 tracking-widest uppercase">Our master pâtissier will consult on design pricing</p>
                </>
              ) : (
                <>
                  <p className="text-3xl font-serif text-white italic font-light tracking-tight leading-tight">Awaiting Atelier Consultation</p>
                  <p className="text-[9px] font-mono text-pink-200/60 mt-6 tracking-widest uppercase">Curated calculation within 24 hours</p>
                </>
              )}
            </div>
          </div>

          <motion.button 
            whileHover={{ scale: 1.01, y: -2 }}
            whileTap={{ scale: 0.99 }}
            disabled={!order.customerName || !order.phone || !order.email || loading}
            onClick={handleFinish}
            className="w-full bg-pink-950 text-white py-8 rounded-full mt-16 font-bold text-sm tracking-[0.4em] shadow-[0_20px_60px_rgba(0,0,0,0.2)] disabled:opacity-30 transition-all uppercase border border-white/10"
          >
            {loading ? 'Processing Order...' : 'Place Bespoke Order'}
          </motion.button>
        </div>
      )}
    </div>
  </div>
  );
};

export default OrderForm;
