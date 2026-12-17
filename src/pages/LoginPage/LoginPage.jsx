import { useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { api, setSession } from '../../services/api.js';
import { useToast } from '../../components/ToastProvider/ToastProvider.jsx';
import { getDefaultRoute, shouldOpenSellerPdv } from '../../utils/permissions.js';
import './LoginPage.css';

export function LoginPage() {
  const { state } = useLocation();
  const navigate = useNavigate();
  const toast = useToast();
  const [form, setForm] = useState({ username: '', password: '' });
  const [message, setMessage] = useState('');

  async function submit(event) {
    event.preventDefault();
    try {
      const response = await api.post('/auth/login', form);
      setSession(response.data.token, response.data.user);
      toast.success('Login realizado com sucesso.');
      const target = state?.returnTo;
      const direct=typeof target === 'string' && /^\/(?![\/\\])/.test(target) && target !== '/';
      navigate(direct?target:getDefaultRoute(response.data.user), {replace:true,state:{openSellerPdv:!direct&&shouldOpenSellerPdv(response.data.user)}});
    } catch {
      toast.error('Usuário ou senha inválidos.');
      setMessage('Usuário ou senha inválidos.');
    }
  }

  return (
    <main className="login-page">
      <form className="login-page__form" onSubmit={submit}>
        <h1 className="login-page__title">OliMen Gestão</h1>
        <label className="field">
          <span className="field__label">Usuário</span>
          <input className="field__input" value={form.username} onChange={(event) => setForm({ ...form, username: event.target.value })} required />
        </label>
        <label className="field">
          <span className="field__label">Senha</span>
          <input className="field__input" type="password" value={form.password} onChange={(event) => setForm({ ...form, password: event.target.value })} required />
        </label>
        {message && <p className="login-page__message">{message}</p>}
        <button className="button button_primary" type="submit">Entrar</button>
        <Link className="button" to="/registrar">Solicitar cadastro</Link>
      </form>
    </main>
  );
}
