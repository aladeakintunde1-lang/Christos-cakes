import React, { useState, useEffect } from 'react';
import { BrowserRouter as Router, Routes, Route, useNavigate, useLocation } from 'react-router-dom';
import { ShoppingBag, Lock, ClipboardList, Receipt, Settings as SettingsIcon } from 'lucide-react';
import CustomerPortal from './components/CustomerPortal';
import AdminPortal from './components/AdminPortal';
import OrderForm from './components/OrderForm';
import OrderView from './components/OrderView';
import ErrorBoundary from './components/ErrorBoundary';
import { InvoicePrintView } from './components/InvoicePrintView';
import { UserRole } from './types';
import { syncWithSupabase, seedPastries } from './utils/storage';
import { PASTRIES } from './constants';

const HashRedirector = () => {
  const navigate = useNavigate();
  useEffect(() => {
    if (window.location.hash && window.location.hash.startsWith('#/')) {
      const target = window.location.hash.slice(1);
      navigate(target, { replace: true });
    }
  }, [navigate]);
  return null;
};

const Navigation = ({ role, setRole }: { role: UserRole; setRole: (r: UserRole) => void }) => {
  const navigate = useNavigate();
  const location = useLocation();
  
  if (location.pathname.startsWith('/invoice')) {
    return null;
  }

  const isStoreActive = location.pathname === '/' || location.pathname === '/order';
  const isAdminActive = location.pathname.startsWith('/admin');
  const activeTab = new URLSearchParams(location.search).get('tab') || 'orders';

  const isOrdersActive = isAdminActive && activeTab === 'orders';
  const isInvoicesActive = isAdminActive && activeTab === 'invoices';
  const isSettingsActive = isAdminActive && activeTab === 'settings';

  return (
    <nav className="fixed bottom-0 left-0 right-0 bg-white/80 backdrop-blur-xl border-t border-slate-200/60 px-4 md:px-8 py-2 md:py-3 flex justify-around md:justify-center md:gap-8 items-center z-50 transition-all duration-300 shadow-[0_-10px_40px_rgba(219,39,119,0.08)] md:top-0 md:bottom-auto md:border-t-0 md:border-b">
      {/* Boutique / Storefront */}
      <button 
        onClick={() => { setRole(UserRole.CUSTOMER); navigate('/'); }}
        className={`flex flex-col items-center gap-1 transition-all duration-300 group cursor-pointer px-3 py-1 rounded-2xl ${isStoreActive ? 'text-pink-600 font-black' : 'text-slate-500 hover:text-pink-500'}`}
      >
        <div className={`p-2 rounded-xl transition-all duration-300 ${isStoreActive ? 'bg-pink-100 shadow-sm text-pink-600 scale-105' : 'bg-transparent group-hover:bg-pink-50'}`}>
          <ShoppingBag className="h-5 w-5" strokeWidth={2} />
        </div>
        <span className="text-[10px] uppercase font-bold tracking-wider">Boutique</span>
      </button>

      {/* Orders Management */}
      <button 
        onClick={() => { setRole(UserRole.ADMIN); navigate('/admin?tab=orders'); }}
        className={`flex flex-col items-center gap-1 transition-all duration-300 group cursor-pointer px-3 py-1 rounded-2xl ${isOrdersActive ? 'text-pink-600 font-black' : 'text-slate-500 hover:text-pink-500'}`}
      >
        <div className={`p-2 rounded-xl transition-all duration-300 ${isOrdersActive ? 'bg-pink-100 shadow-sm text-pink-600 scale-105' : 'bg-transparent group-hover:bg-pink-50'}`}>
          <ClipboardList className="h-5 w-5" strokeWidth={2} />
        </div>
        <span className="text-[10px] uppercase font-bold tracking-wider">Orders</span>
      </button>

      {/* Invoices */}
      <button 
        onClick={() => { setRole(UserRole.ADMIN); navigate('/admin?tab=invoices'); }}
        className={`flex flex-col items-center gap-1 transition-all duration-300 group cursor-pointer px-3 py-1 rounded-2xl ${isInvoicesActive ? 'text-pink-600 font-black' : 'text-slate-500 hover:text-pink-500'}`}
      >
        <div className={`p-2 rounded-xl transition-all duration-300 ${isInvoicesActive ? 'bg-pink-100 shadow-sm text-pink-600 scale-105' : 'bg-transparent group-hover:bg-pink-50'}`}>
          <Receipt className="h-5 w-5" strokeWidth={2} />
        </div>
        <span className="text-[10px] uppercase font-bold tracking-wider">Invoices</span>
      </button>

      {/* Settings / Make.com Automation Suite */}
      <button 
        onClick={() => { setRole(UserRole.ADMIN); navigate('/admin?tab=settings'); }}
        className={`flex flex-col items-center gap-1 transition-all duration-300 group cursor-pointer px-3 py-1 rounded-2xl relative ${isSettingsActive ? 'text-purple-700 font-black' : 'text-slate-500 hover:text-purple-600'}`}
      >
        <div className={`p-2 rounded-xl transition-all duration-300 relative ${isSettingsActive ? 'bg-purple-100 shadow-sm text-purple-700 scale-105' : 'bg-transparent group-hover:bg-purple-50'}`}>
          <SettingsIcon className="h-5 w-5" strokeWidth={2} />
          <span className="absolute -top-1 -right-1 flex h-2.5 w-2.5">
            <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-purple-400 opacity-75"></span>
            <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-purple-600"></span>
          </span>
        </div>
        <div className="flex items-center gap-1">
          <span className="text-[10px] uppercase font-bold tracking-wider">Settings</span>
          <span className="hidden sm:inline-block text-[8px] bg-purple-100 text-purple-800 font-black px-1.5 py-0.5 rounded-full">Make.com</span>
        </div>
      </button>
    </nav>
  );
};

const AppShell: React.FC<{ role: UserRole; setRole: (r: UserRole) => void }> = ({ role, setRole }) => {
  const location = useLocation();
  const isInvoicePage = location.pathname.startsWith('/invoice');

  return (
    <div className={isInvoicePage ? 'min-h-screen bg-slate-100/60 print:min-h-0 print:bg-white' : 'min-h-screen flex flex-col soft-pink-bg print:min-h-0 print:bg-white'}>
      <Navigation role={role} setRole={setRole} />
      <main
        className={
          isInvoicePage
            ? 'w-full print:p-0 print:m-0'
            : 'flex-grow max-w-5xl mx-auto w-full px-4 pt-8 pb-24 md:pb-16 md:pt-32 print:p-0 print:m-0 print:max-w-full'
        }
      >
        <Routes>
          <Route path="/" element={<CustomerPortal />} />
          <Route path="/order" element={<OrderForm />} />
          <Route path="/admin" element={<AdminPortal />} />
          <Route path="/order/:orderId" element={<OrderView />} />
          <Route path="/invoice/:invoiceId" element={<InvoicePrintView />} />
          {/* Fallback for any unknown route to boutique */}
          <Route path="*" element={<CustomerPortal />} />
        </Routes>
      </main>
    </div>
  );
};

const App: React.FC = () => {
  const [role, setRole] = useState<UserRole>(UserRole.CUSTOMER);

  useEffect(() => {
    const init = async () => {
      try {
        await seedPastries(PASTRIES);
        await syncWithSupabase();
      } catch (err) {
        console.warn('Initialization sync warning:', err);
      }
    };
    init();
  }, []);

  return (
    <ErrorBoundary>
      <Router>
        <HashRedirector />
        <AppShell role={role} setRole={setRole} />
      </Router>
    </ErrorBoundary>
  );
};

export default App;
