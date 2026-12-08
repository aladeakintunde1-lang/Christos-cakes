import React, { useEffect, useRef, useState } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { Printer, ChevronLeft, CreditCard } from 'lucide-react';
import { getInvoiceById, getOwnerSettings, getOrders, refreshDraftInvoiceFromOrder } from '../utils/storage';
import { Invoice, OwnerProfile } from '../types';
import { PICKUP_ADDRESS, SHOP_POSTCODE } from '../constants';

const CHRISTOS_CAKES_LOGO = '/assets/aistudio/image_25b19251.png';
const MAX_SINGLE_PAGE_PRINT_HEIGHT_PX = 920;

export const InvoicePrintView: React.FC = () => {
  const { invoiceId } = useParams<{ invoiceId: string }>();
  const navigate = useNavigate();
  const [invoice, setInvoice] = useState<Invoice | null>(null);
  const [ownerInfo] = useState<OwnerProfile>(getOwnerSettings());
  const [printZoom, setPrintZoom] = useState<number>(1);
  const sheetRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (invoiceId) {
      const found = getInvoiceById(invoiceId);
      if (found) {
        if (found.status === 'Draft' && (found.subtotal || 0) === 0) {
          const linkedOrder = getOrders().find(
            o => o.id === found.orderId || o.orderNumber === found.orderNumber
          );
          if (linkedOrder) {
            const refreshed = refreshDraftInvoiceFromOrder(linkedOrder);
            setInvoice(refreshed || found);
            return;
          }
        }
        setInvoice(found);
      }
    }
  }, [invoiceId]);

  const applySinglePagePrintScale = () => {
    const el = sheetRef.current;
    if (!el) return;
    // Measure natural height at printable A4 width (~748px) and scale down if a long invoice exceeds 1 page
    const prevWidth = el.style.width;
    const prevMaxWidth = el.style.maxWidth;
    el.style.zoom = '1';
    if (el.offsetWidth < 680) {
      el.style.width = '748px';
      el.style.maxWidth = '748px';
    }
    const measuredHeight = el.scrollHeight;
    el.style.width = prevWidth;
    el.style.maxWidth = prevMaxWidth;

    if (measuredHeight > MAX_SINGLE_PAGE_PRINT_HEIGHT_PX) {
      const scale = Math.max(0.4, Number((MAX_SINGLE_PAGE_PRINT_HEIGHT_PX / measuredHeight).toFixed(3)));
      el.style.zoom = String(scale);
      setPrintZoom(scale);
    } else {
      el.style.zoom = '1';
      setPrintZoom(1);
    }
  };

  const resetPrintScale = () => {
    const el = sheetRef.current;
    if (el) {
      el.style.zoom = '';
    }
    setPrintZoom(1);
  };

  useEffect(() => {
    const onBeforePrint = () => applySinglePagePrintScale();
    const onAfterPrint = () => resetPrintScale();
    window.addEventListener('beforeprint', onBeforePrint);
    window.addEventListener('afterprint', onAfterPrint);
    return () => {
      window.removeEventListener('beforeprint', onBeforePrint);
      window.removeEventListener('afterprint', onAfterPrint);
    };
  }, [invoice]);

  const handlePrint = () => {
    applySinglePagePrintScale();
    window.print();
  };

  if (!invoice) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
        <div className="bg-white p-12 rounded-[2.5rem] shadow-xl text-center max-w-md">
          <p className="text-xl font-serif text-slate-900 mb-4 font-bold">Invoice Not Found</p>
          <p className="text-sm text-slate-400 mb-6">The requested invoice ID could not be loaded.</p>
          <button
            onClick={() => navigate('/admin')}
            className="bg-slate-900 text-white px-6 py-3 rounded-full text-xs font-bold uppercase tracking-widest hover:bg-black transition-all"
          >
            Return to Dashboard
          </button>
        </div>
      </div>
    );
  }

  const isPaid = invoice.status === 'Paid';

  return (
    <div className="min-h-screen bg-slate-100/60 py-6 px-4 sm:px-6 print:min-h-0 print:bg-white print:p-0 print:m-0">
      {/* Floating Action Bar (Hidden when printing) */}
      <div className="max-w-4xl mx-auto mb-5 flex flex-wrap items-center justify-between gap-4 print:hidden">
        <button
          onClick={() => navigate('/admin')}
          className="text-slate-500 hover:text-slate-800 text-xs font-bold uppercase tracking-widest flex items-center gap-2 bg-white px-5 py-3 rounded-2xl shadow-sm border border-slate-200 transition-all cursor-pointer"
        >
          <ChevronLeft className="h-4 w-4" />
          Dashboard
        </button>

        <div className="flex items-center gap-3">
          <button
            onClick={handlePrint}
            className="bg-pink-600 hover:bg-pink-700 text-white px-6 py-3 rounded-2xl text-xs font-black uppercase tracking-widest shadow-lg shadow-pink-200 flex items-center gap-2 transition-all cursor-pointer active:scale-95"
          >
            <Printer className="h-4 w-4" />
            Print / Save to PDF
          </button>
        </div>
      </div>

      {/* Main Printable Document Sheet (Single-Page A4 Layout) */}
      <div
        ref={sheetRef}
        style={printZoom < 1 ? { zoom: printZoom } : undefined}
        className="invoice-print-sheet relative max-w-4xl mx-auto bg-white shadow-2xl rounded-[2rem] border border-slate-200/80 overflow-hidden print:shadow-none print:border-none print:m-0 print:rounded-none print:max-w-full print:w-full"
      >
        {/* Centered Christos Cakes Logo Watermark */}
        <div
          className="pointer-events-none select-none absolute inset-0 flex items-center justify-center z-0 overflow-hidden"
          aria-hidden="true"
        >
          <img
            src={CHRISTOS_CAKES_LOGO}
            alt=""
            className="w-[300px] sm:w-[360px] print:w-[320px] h-auto object-contain opacity-[0.07] print:opacity-[0.08]"
          />
        </div>

        {/* Top Decorative Stripe */}
        <div className="relative z-10 h-2 w-full bg-gradient-to-r from-pink-600 via-rose-500 to-pink-700 print:h-1.5" />

        <div className="relative z-10 p-6 sm:p-10 print:px-6 print:py-4 space-y-6 print:space-y-3">
          {/* Header */}
          <div className="flex flex-col sm:flex-row print:flex-row justify-between items-start sm:items-center print:items-center gap-5 pb-6 print:pb-3 border-b border-slate-100">
            <div className="flex items-center gap-5 print:gap-4">
              <div className="w-[74px] h-[84px] print:w-[60px] print:h-[68px] bg-white rounded-xl border border-slate-100 flex items-center justify-center overflow-hidden shrink-0 print:border-slate-200">
                <img
                  src={CHRISTOS_CAKES_LOGO}
                  alt="Christos Cakes Logo"
                  className="w-full h-full object-cover scale-[1.12]"
                />
              </div>
              <div>
                <h1 className="text-2xl sm:text-3xl print:text-2xl font-serif font-bold text-slate-900 tracking-tight">
                  Christos Cakes
                </h1>
                <p className="text-[10px] print:text-[9px] font-black uppercase tracking-[0.28em] text-pink-600 mt-0.5">
                  Bespoke Luxury Atelier
                </p>
                <div className="text-[11px] print:text-[10px] text-slate-500 mt-1.5 space-y-0.5 leading-snug">
                  <p>{ownerInfo.pickupAddress || PICKUP_ADDRESS}</p>
                  <p>{ownerInfo.shopPostcode || SHOP_POSTCODE}, United Kingdom</p>
                </div>
              </div>
            </div>

            <div className="text-left sm:text-right print:text-right">
              {invoice.status !== 'Draft' && (
                <div className="inline-block mb-1.5">
                  <span
                    className={`text-[10px] font-black uppercase px-3.5 py-1 rounded-full border tracking-widest ${
                      isPaid
                        ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                        : 'bg-blue-50 text-blue-800 border-blue-200'
                    }`}
                  >
                    {invoice.status.toUpperCase()}
                  </span>
                </div>
              )}
              <h2 className="text-2xl sm:text-3xl print:text-2xl font-mono font-bold text-slate-900">
                {invoice.invoiceNumber}
              </h2>
              <p className="text-xs print:text-[11px] text-slate-500 mt-0.5">
                Order Ref: <span className="font-mono font-bold text-slate-700">#{invoice.orderNumber}</span>
              </p>
            </div>
          </div>

          {/* Bill To & Invoice Dates */}
          <div className="grid grid-cols-1 sm:grid-cols-2 print:grid-cols-2 gap-6 print:gap-4 p-6 print:p-4 bg-slate-50/60 rounded-2xl border border-slate-100 print:bg-white/60 print:border-slate-200">
            <div>
              <p className="text-[9px] font-black uppercase tracking-widest text-slate-400 mb-1.5">Billed To</p>
              <h3 className="text-lg print:text-base font-serif font-bold text-slate-900 leading-tight">
                {invoice.customerName}
              </h3>
              <div className="text-xs print:text-[11px] text-slate-600 mt-1.5 space-y-0.5">
                {invoice.customerEmail && <p>{invoice.customerEmail}</p>}
                {invoice.customerPhone && <p>{invoice.customerPhone}</p>}
                {invoice.customerAddress && (
                  <p className="text-slate-600 mt-1 whitespace-pre-line">{invoice.customerAddress}</p>
                )}
              </div>
            </div>

            <div className="sm:text-right print:text-right space-y-2.5 print:space-y-1.5">
              <div>
                <p className="text-[9px] font-black uppercase tracking-widest text-slate-400">Issue Date</p>
                <p className="text-sm print:text-xs font-bold text-slate-800">
                  {new Date(invoice.issueDate).toLocaleDateString('en-GB', {
                    day: 'numeric',
                    month: 'long',
                    year: 'numeric'
                  })}
                </p>
              </div>
              <div>
                <p className="text-[9px] font-black uppercase tracking-widest text-slate-400">Due / Event Date</p>
                <p className="text-sm print:text-xs font-bold text-pink-700">
                  {new Date(invoice.dueDate).toLocaleDateString('en-GB', {
                    day: 'numeric',
                    month: 'long',
                    year: 'numeric'
                  })}
                </p>
              </div>
            </div>
          </div>

          {/* Line Items Table */}
          <div className="border border-slate-200 rounded-2xl overflow-hidden bg-white/75 print:bg-transparent print:border-slate-300">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50/80 border-b border-slate-200 text-[9px] font-black uppercase tracking-widest text-slate-500 print:bg-slate-100/80">
                  <th className="py-3 px-5 print:py-2 print:px-4">Description</th>
                  <th className="py-3 px-3 print:py-2 print:px-3 text-center">Qty</th>
                  <th className="py-3 px-5 print:py-2 print:px-4 text-right">Unit Price</th>
                  <th className="py-3 px-5 print:py-2 print:px-4 text-right">Amount</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs print:text-[11px]">
                {invoice.items.map((item, idx) => (
                  <tr key={idx} className="print:break-inside-avoid">
                    <td className="py-3 px-5 print:py-2 print:px-4 font-medium text-slate-800 leading-snug max-w-md">
                      {item.description}
                    </td>
                    <td className="py-3 px-3 print:py-2 print:px-3 text-center font-bold text-slate-700 font-mono tabular-nums">
                      {item.quantity}
                    </td>
                    <td className="py-3 px-5 print:py-2 print:px-4 text-right font-mono tabular-nums text-slate-600">
                      £{(item.unitPrice || 0).toFixed(2)}
                    </td>
                    <td className="py-3 px-5 print:py-2 print:px-4 text-right font-mono tabular-nums font-bold text-slate-900">
                      £{(item.total || 0).toFixed(2)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Calculations & Bank Transfer */}
          <div className="grid grid-cols-1 md:grid-cols-2 print:grid-cols-2 gap-6 print:gap-4 items-start pt-1 print:break-inside-avoid">
            {/* Bank Details & Terms */}
            <div className="space-y-4 print:space-y-2.5">
              <div className="p-5 print:p-3.5 bg-pink-50/45 rounded-2xl border border-pink-100/70 print:bg-white/75 print:border-pink-200">
                <h4 className="text-[10px] font-black uppercase tracking-widest text-pink-900 mb-3 print:mb-2 flex items-center gap-2">
                  <CreditCard className="h-3.5 w-3.5 text-pink-600" />
                  Bank Transfer Payment Details
                </h4>
                <div className="grid grid-cols-2 gap-2.5 print:gap-2 text-xs print:text-[11px]">
                  <div>
                    <span className="text-[9px] text-slate-400 uppercase tracking-wider block">Bank</span>
                    <span className="font-bold text-slate-800">{ownerInfo.bankName || 'Monzo'}</span>
                  </div>
                  <div>
                    <span className="text-[9px] text-slate-400 uppercase tracking-wider block">Account Name</span>
                    <span className="font-bold text-slate-800">{ownerInfo.accountName || 'Christianah Alade'}</span>
                  </div>
                  <div>
                    <span className="text-[9px] text-slate-400 uppercase tracking-wider block">Sort Code</span>
                    <span className="font-mono font-bold text-slate-800">{ownerInfo.sortCode || '04-00-03'}</span>
                  </div>
                  <div>
                    <span className="text-[9px] text-slate-400 uppercase tracking-wider block">Account Number</span>
                    <span className="font-mono font-bold text-slate-800">{ownerInfo.accountNumber || '90709406'}</span>
                  </div>
                </div>
                <div className="mt-2.5 pt-2.5 border-t border-pink-100 text-[11px] print:text-[10px] text-pink-950">
                  <span className="font-bold">Payment Reference: </span>
                  <span className="font-semibold">
                    {ownerInfo.reference && ownerInfo.reference.toLowerCase() !== 'your name only please'
                      ? ownerInfo.reference
                      : 'Your name alone'}
                  </span>
                </div>
              </div>

              {invoice.paymentTerms && (
                <div className="text-[10px] print:text-[9.5px] text-slate-500 leading-snug">
                  <span className="font-bold uppercase tracking-wider text-slate-600 block mb-0.5">
                    Terms & Conditions
                  </span>
                  <p>{invoice.paymentTerms}</p>
                </div>
              )}
            </div>

            {/* Calculations Summary */}
            <div className="bg-slate-50/80 p-5 print:p-4 rounded-2xl border border-slate-200/80 space-y-2 print:space-y-1.5 print:bg-white/75 print:border-slate-300">
              <div className="flex justify-between text-xs print:text-[11px] text-slate-600">
                <span>Subtotal</span>
                <span className="font-mono tabular-nums font-semibold">£{(invoice.subtotal || 0).toFixed(2)}</span>
              </div>

              {invoice.discountAmount > 0 && (
                <div className="flex justify-between text-xs print:text-[11px] text-emerald-700">
                  <span>
                    Discount ({invoice.discountType === 'percentage' ? `${invoice.discountValue}%` : 'Fixed'})
                  </span>
                  <span className="font-mono tabular-nums">-£{(invoice.discountAmount || 0).toFixed(2)}</span>
                </div>
              )}

              {invoice.taxRate > 0 && (
                <div className="flex justify-between text-xs print:text-[11px] text-slate-600">
                  <span>VAT / Tax ({invoice.taxRate}%)</span>
                  <span className="font-mono tabular-nums">+£{(invoice.taxAmount || 0).toFixed(2)}</span>
                </div>
              )}

              {invoice.deliveryCharge > 0 && (
                <div className="flex justify-between text-xs print:text-[11px] text-slate-600">
                  <span>White-Glove Delivery</span>
                  <span className="font-mono tabular-nums">£{(invoice.deliveryCharge || 0).toFixed(2)}</span>
                </div>
              )}

              {invoice.otherFees > 0 && (
                <div className="flex justify-between text-xs print:text-[11px] text-slate-600">
                  <span>{invoice.otherFeesDescription || 'Additional Services'}</span>
                  <span className="font-mono tabular-nums">£{(invoice.otherFees || 0).toFixed(2)}</span>
                </div>
              )}

              <div className="pt-3 print:pt-2 border-t-2 border-slate-900 flex justify-between items-center text-slate-900">
                <span className="text-xs sm:text-sm font-black uppercase tracking-wider">Total Amount Due</span>
                <span className="text-xl sm:text-2xl font-serif font-black text-pink-700 tabular-nums">
                  £{(invoice.total || 0).toFixed(2)}
                </span>
              </div>

              {isPaid && (
                <div className="mt-2 p-2.5 bg-emerald-50 rounded-xl border border-emerald-200 text-center text-xs font-bold text-emerald-800">
                  ✓ This invoice has been marked as fully settled.
                </div>
              )}
            </div>
          </div>

          {/* Footer Note */}
          <div className="pt-4 print:pt-2.5 border-t border-slate-100 text-center text-[10px] print:text-[9px] text-slate-400">
            <p className="font-serif italic text-slate-600 text-xs sm:text-sm print:text-xs mb-0.5">
              "Every bespoke confection is crafted with patience, passion, and perfection."
            </p>
            <p>Christos Cakes Boutique · www.christoscakes.co.uk · enquiries@christoscakes.co.uk</p>
          </div>
        </div>
      </div>
    </div>
  );
};
