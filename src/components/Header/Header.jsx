import { LogOut, Moon, Sun } from 'lucide-react';
import { useState,useEffect } from 'react';
import { useNavigate,useLocation } from 'react-router-dom';
import { getStoredUser, logout } from '../../services/api.js';
import './Header.css';
import { CalendarBell } from '../../calendar/Notifications.jsx';
import { canAccessPermission,shouldOpenSellerPdv } from '../../utils/permissions.js';
import { DirectSaleModal } from '../DirectSaleModal.jsx';

export function Header() {
  const navigate = useNavigate();
  const location=useLocation();
  const user = getStoredUser();
  const [theme, setTheme] = useState(() => document.documentElement.dataset.theme || 'light');
  const [pdvOpen,setPdvOpen] = useState(false);
  useEffect(()=>{
    if(!location.state?.openSellerPdv)return;
    if(shouldOpenSellerPdv(user))setPdvOpen(true);
    navigate({pathname:location.pathname,search:location.search,hash:location.hash},{replace:true,state:{...location.state,openSellerPdv:false}});
  },[location.key]);

  function toggleTheme() {
    const nextTheme = theme === 'dark' ? 'light' : 'dark';
    document.documentElement.dataset.theme = nextTheme;
    localStorage.setItem('controle-os-theme', nextTheme);
    setTheme(nextTheme);
  }

  function handleLogout() {
    logout(navigate);
  }

  return (
    <><header className="header">
      {canAccessPermission(user,'commercial.sales.create')&&<button className="button button_primary header__new-sale" type="button" onClick={()=>setPdvOpen(true)}>+ Nova venda</button>}
      <div>
        <strong>{user?.name || 'Usuário'}</strong>
        <span className="header__role">{user?.role_name || user?.role_slug || user?.role || ''}</span>
      </div>
      <CalendarBell />
      <button className="header__button" type="button" onClick={toggleTheme} title={theme === 'dark' ? 'Modo claro' : 'Modo escuro'} aria-label={theme === 'dark' ? 'Ativar modo claro' : 'Ativar modo escuro'}>
        {theme === 'dark' ? <Sun size={18} /> : <Moon size={18} />}
      </button>
      <button className="header__button" type="button" onClick={handleLogout} title="Sair">
        <LogOut size={18} />
      </button>
    </header>{pdvOpen&&<DirectSaleModal onClose={()=>setPdvOpen(false)}/>}</>
  );
}
