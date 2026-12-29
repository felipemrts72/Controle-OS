import {applyZipAddress,zipReviewMessage} from '../../../shared/customerZip.js';
import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, Pencil, Save } from 'lucide-react';
import { useToast } from '../../components/ToastProvider/ToastProvider.jsx';
import { api, getStoredUser } from '../../services/api.js';
import { canAccessPermission } from '../../utils/permissions.js';
import './CommercialCustomers.css';

const emptyCustomer = {
  person_type: '', name: '', trade_name: '', tax_id: '', phone: '', whatsapp: '', email: '',
  zip_code: '', address: '', address_number: '', complement: '', neighborhood: '', city: '', state: '', notes: '',
};

function onlyDigits(value, limit) {
  return value.replace(/\D/g, '').slice(0, limit);
}
const maskTax=value=>{const d=onlyDigits(value,14);return d.length<=11?d.replace(/(\d{3})(\d)/,'$1.$2').replace(/(\d{3})(\d)/,'$1.$2').replace(/(\d{3})(\d{1,2})$/,'$1-$2'):d.replace(/(\d{2})(\d)/,'$1.$2').replace(/(\d{3})(\d)/,'$1.$2').replace(/(\d{3})(\d)/,'$1/$2').replace(/(\d{4})(\d{1,2})$/,'$1-$2')};
const maskPhone=value=>onlyDigits(value,11).replace(/^(\d{2})(\d)/,'($1) $2').replace(/(\d{4,5})(\d{4})$/,'$1-$2');
const maskZip=value=>onlyDigits(value,8).replace(/^(\d{5})(\d)/,'$1-$2');

export function CustomerFormPage({ mode }) {
  const { id } = useParams();
  const navigate = useNavigate();
  const toast = useToast();
  const user = getStoredUser();
  const isCreate = mode === 'create';
  const isReadOnly = mode === 'view';
  const canEdit = canAccessPermission(user, 'commercial.customers.edit');
  const [form, setForm] = useState(emptyCustomer);
  const [loading, setLoading] = useState(!isCreate);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [cepBusy,setCepBusy]=useState(false),[cepNotice,setCepNotice]=useState('');
  const tradeEdited=useRef(false),formRef=useRef(null);

  useEffect(() => {
    if (isCreate) return;
    let active = true;
    api.get(`/commercial/customers/${id}`)
      .then((response) => {
        if (!active) return;
        setForm(Object.fromEntries(Object.keys(emptyCustomer).map((key) => [key, response.data[key] ?? ''])));
        tradeEdited.current=Boolean(response.data.trade_name&&response.data.trade_name!==response.data.name);
      })
      .catch((requestError) => {
        if (active) setError(requestError.response?.data?.message || 'Não foi possível carregar o cliente.');
      })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [id, isCreate]);

  function change(event) {
    const { name, value } = event.target;
    let nextValue = value;
    if (name === 'tax_id') nextValue = onlyDigits(value, 14);
    if (name === 'zip_code') nextValue = onlyDigits(value, 8);
    if (name === 'phone'||name === 'whatsapp') nextValue=onlyDigits(value,11);
    if (name === 'state') nextValue = value.replace(/[^a-z]/gi, '').toUpperCase().slice(0, 2);
    if(name==='trade_name')tradeEdited.current=true;
    setForm((current) => ({ ...current, [name]: nextValue,...(name==='name'&&!tradeEdited.current?{trade_name:nextValue}:{}) }));
  }

  async function lookupZip(){if(form.zip_code.length!==8){setError('Informe um CEP com oito dígitos.');return;}setCepBusy(true);setError('');setCepNotice('');try{const data=(await api.get('/commercial/customers/cep/'+form.zip_code)).data;if(!data.found){setError(data.message||'CEP não encontrado. Preencha o endereço manualmente.');return;}setForm(current=>applyZipAddress(current,data,form.zip_code));setCepNotice(zipReviewMessage);}catch(error){setError(error.response?.data?.message||'Consulta de CEP indisponível. Preencha o endereço manualmente.')}finally{setCepBusy(false)}}
  function advance(event){if(event.key!=='Enter'||event.shiftKey||event.target.tagName==='TEXTAREA'||event.target.tagName==='SELECT')return;event.preventDefault();const controls=[...event.currentTarget.querySelectorAll('input:not([disabled]),select:not([disabled]),textarea:not([disabled])')];controls[controls.indexOf(event.target)+1]?.focus()}

  async function submit(event) {
    event.preventDefault();
    if (!event.currentTarget.reportValidity()) {event.currentTarget.querySelector(':invalid')?.focus();return;}
    try {
      setSaving(true);
      setError('');
      const response = isCreate
        ? await api.post('/commercial/customers', form)
        : await api.put(`/commercial/customers/${id}`, form);
      toast.success(isCreate ? 'Cliente cadastrado.' : 'Cliente atualizado.');
      navigate(`/comercial/clientes/${response.data.id}`, { replace: true });
    } catch (requestError) {
      const message = requestError.response?.data?.message || 'Não foi possível salvar o cliente.';
      setError(message);
      toast.error(message);
    } finally {
      setSaving(false);
    }
  }

  if (loading) return <section className="page"><div className="panel">Carregando cliente...</div></section>;
  if (error && isReadOnly) {
    return <section className="page"><div className="panel commercial-customers__feedback_error"><p>{error}</p><Link className="button" to="/comercial/clientes">Voltar</Link></div></section>;
  }

  const disabled = isReadOnly || saving;
  const title = isCreate ? 'Novo cliente' : isReadOnly ? form.name || 'Cliente' : 'Editar cliente';
  const field = (name, label, options = {}) => (
    <label className={`field ${options.wide ? 'commercial-customer-form__wide' : ''}`}>
      <span className="field__label">{label}</span>
      {options.textarea ? (
        <textarea className="field__input commercial-customer-form__textarea" name={name} value={form[name]} onChange={change} disabled={disabled} maxLength={options.maxLength} />
      ) : (
        <input className="field__input" name={name} type={options.type || 'text'} value={name==='tax_id'?maskTax(form[name]):name==='zip_code'?maskZip(form[name]):['phone','whatsapp'].includes(name)?maskPhone(form[name]):form[name]} onChange={change} disabled={disabled} required={options.required} maxLength={options.maxLength} />
      )}
    </label>
  );

  return (
    <section className="page commercial-customer-form">
      <header className="page__header">
        <div>
          <h1 className="page__title">{title}</h1>
          <p className="commercial-customers__subtitle">Os dados pertencem ao cadastro mestre usado também pela Produção.</p>
        </div>
        <div className="page__actions">
          <Link className="button" to="/comercial/clientes"><ArrowLeft size={18} /> Clientes</Link>
          {isReadOnly && canEdit && <Link className="button button_primary" to={`/comercial/clientes/${id}/editar`}><Pencil size={18} /> Editar</Link>}
        </div>
      </header>

      <form ref={formRef} className="commercial-customer-form__content" onSubmit={submit} onKeyDown={advance} noValidate>
        <section className="panel commercial-customer-form__section">
          <h2>Identificação</h2>
          <div className="form-grid">
            <label className="field">
              <span className="field__label">Tipo de pessoa</span>
              <select className="field__input" name="person_type" value={form.person_type} onChange={change} disabled={disabled}>
                <option value="">Não informado</option>
                <option value="individual">Pessoa física</option>
                <option value="legal">Pessoa jurídica</option>
              </select>
            </label>
            {field('name', form.person_type === 'legal' ? 'Razão social' : 'Nome', { required: true, maxLength: 180 })}
            {field('trade_name', 'Nome fantasia', { maxLength: 180 })}
            {field('tax_id', 'CPF/CNPJ', { maxLength: 18 })}
          </div>
        </section>

        <section className="panel commercial-customer-form__section">
          <h2>Contato</h2>
          <div className="form-grid">
            {field('phone', 'Telefone', { maxLength: 20 })}
            {field('whatsapp', 'WhatsApp', { maxLength: 20 })}
            {field('email', 'E-mail', { type: 'email', maxLength: 180 })}
          </div>
        </section>

        <section className="panel commercial-customer-form__section">
          <h2>Endereço</h2>
          <div className="form-grid">
            <div className="commercial-customer-form__zip">{field('zip_code', 'CEP', { maxLength: 9 })}{!disabled&&<button className="button" type="button" disabled={cepBusy||form.zip_code.length!==8} onClick={lookupZip}>{cepBusy?'Consultando…':'Buscar CEP'}</button>}</div>
            {field('address', 'Logradouro', { maxLength: 180 })}
            {field('address_number', 'Número', { maxLength: 30 })}
            {field('complement', 'Complemento', { maxLength: 120 })}
            {field('neighborhood', 'Bairro', { maxLength: 120 })}
            {field('city', 'Cidade', { maxLength: 120 })}
            {field('state', 'UF', { maxLength: 2 })}{cepNotice&&<p role="status">{cepNotice}</p>}
          </div>
        </section>

        <section className="panel commercial-customer-form__section">
          <h2>Observações</h2>
          <div className="form-grid">{field('notes', 'Observações comerciais', { textarea: true, wide: true, maxLength: 5000 })}</div>
        </section>

        {!isReadOnly && (
          <div className="commercial-customer-form__footer">
            {error && <p className="commercial-customers__feedback_error">{error}</p>}
            <button className="button button_primary" type="submit" disabled={saving}><Save size={18} /> {saving ? 'Salvando...' : 'Salvar cliente'}</button>
          </div>
        )}
      </form>
    </section>
  );
}
