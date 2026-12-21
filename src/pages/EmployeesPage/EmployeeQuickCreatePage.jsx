import { useEffect, useState } from 'react';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import { Save } from 'lucide-react';
import { api, getStoredUser } from '../../services/api.js';
import { useToast } from '../../components/ToastProvider/ToastProvider.jsx';
import { canAccessPermission } from '../../utils/permissions.js';
import {MoneyInput} from '../../components/MoneyInput.jsx';
import {formatCpf,formatPhone,formatCnpj,pixTypes} from '../../../shared/employeeInput.js';
import './EmployeesPage.css';

const emptyForm = {
  full_name: '',
  cpf: '',
  ctps_number: '',
  ctps_series: '',
  ctps_state: '',
  zip_code: '',
  street: '',
  address_number: '',
  complement: '',
  neighborhood: '',
  city: '',
  state: '',
  current_salary: '',
  meal_allowance: '',
  pix_key: '',
  pix_key_type: '',
  job_title: '',
  sector_id: '',
};

export function EmployeeQuickCreatePage() {
  const user = getStoredUser();
  const canIncomplete=canAccessPermission(user,'employees.incomplete.save');
  const canCreate = canAccessPermission(user, 'employees.create');
  const toast = useToast();
  const navigate = useNavigate();
  const [form, setForm] = useState(emptyForm);
  const [saving, setSaving] = useState(false);
  const [created, setCreated] = useState(null);
  const [sectors, setSectors] = useState([]);
  const [standard,setStandard]=useState(null);

  useEffect(() => {
    api.get('/sectors')
      .then((response) => setSectors(response.data.filter((sector) => sector.is_active !== false)))
      .catch(() => toast.error('Não foi possível carregar os setores.'));
  }, []);
  useEffect(()=>{let active=true;if(!form.job_title.trim()||!form.sector_id){setStandard(null);return}api.get('/employees/salary-standards/match',{params:{job_title:form.job_title,sector_id:form.sector_id}}).then(r=>{if(active){setStandard(r.data);if(r.data)setForm(current=>({...current,current_salary:r.data.salary}))}}).catch(()=>active&&setStandard(null));return()=>{active=false}},[form.job_title,form.sector_id]);

  if (!canCreate) return <Navigate to="/acesso-negado" replace />;

  function setField(event) {
    const {name}=event.target;let value=event.target.value;
    if(name==='pix_key_type'){setForm(current=>({...current,pix_key_type:value,pix_key:''}));return}
    if(name==='cpf')value=formatCpf(value);
    if(name==='phone'||name==='alternate_phone')value=formatPhone(value);
    if(name==='pix_key')value=form.pix_key_type==='CPF'?formatCpf(value):form.pix_key_type==='CNPJ'?formatCnpj(value):form.pix_key_type==='Celular'?formatPhone(value):value;
    setForm((current) => ({ ...current, [name]: value }));
  }

  async function save(event) {
    event.preventDefault();
    setSaving(true);
    try {
      const response = await api.post('/employees/quick', form);
      setCreated(response.data);
      toast.success('Funcionário cadastrado. A ficha cadastral pode ser completada posteriormente.');
    } catch (error) {
      toast.error(error.response?.data?.message || 'Não foi possível salvar o cadastro rápido.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="page employees-page">
      <div className="page__header">
        <h1 className="page__title">Cadastro rápido</h1>
        <Link className="button" to="/funcionarios">Cancelar</Link>
      </div>

      {created ? (
        <div className="panel employees-page__success">
          <h2>Funcionário cadastrado</h2>
          <p>A ficha cadastral pode ser completada posteriormente.</p>
          <div className="page__actions">
            <button className="button button_primary" type="button" onClick={() => navigate(`/funcionarios/${created.id}`)}>Ver funcionário</button>
            <button className="button" type="button" onClick={() => navigate(`/funcionarios/${created.id}?complete=1`)}>Completar ficha cadastral</button>
          </div>
        </div>
      ) : (
        <form className="panel employees-page__form" onSubmit={save}>
          <section className="employees-page__section">
            <h2>Dados básicos</h2>
            <div className="form-grid">
              <label className="field">
                <span className="field__label">Nome completo <span className="employees-page__required">*</span></span>
                <input className="field__input" name="full_name" value={form.full_name} onChange={setField} required />
              </label>
              <label className="field">
                <span className="field__label">CPF <span className="employees-page__required">*</span></span>
                <input className="field__input" name="cpf" inputMode="numeric" value={form.cpf} onChange={setField} required />
              </label>
            </div>
          </section>

          <section className="employees-page__section">
            <h2>Adicionar outros dados agora</h2>
            <p className="employees-page__hint">Opcional. A ficha cadastral pode ser completada posteriormente.</p>
            <div className="form-grid">
              <label className="field"><span className="field__label">Cargo</span><input className="field__input" name="job_title" value={form.job_title} onChange={setField} /></label>
              <label className="field">
                <span className="field__label">Setor</span>
                <select className="field__input" name="sector_id" value={form.sector_id} onChange={setField}>
                  <option value="">Não informado</option>
                  {sectors.map((sector) => <option key={sector.id} value={sector.id}>{sector.name}</option>)}
                </select>
              </label>
            </div>
          </section>

          <section className="employees-page__section">
            <h2>Carteira de Trabalho (opcional)</h2>
            <div className="form-grid">
              <label className="field">
                <span className="field__label">Número da CTPS</span>
                <input className="field__input" name="ctps_number" value={form.ctps_number} onChange={setField} />
              </label>
              <label className="field">
                <span className="field__label">Série da CTPS</span>
                <input className="field__input" name="ctps_series" value={form.ctps_series} onChange={setField} />
              </label>
              <label className="field">
                <span className="field__label">UF da CTPS</span>
                <input className="field__input" name="ctps_state" value={form.ctps_state} onChange={setField} maxLength={2} />
              </label>
            </div>
          </section>

          <section className="employees-page__section">
            <h2>Endereço</h2>
            <div className="form-grid">
              {[
                ['zip_code', 'CEP'],
                ['street', 'Rua / logradouro'],
                ['address_number', 'Número'],
                ['complement', 'Complemento'],
                ['neighborhood', 'Bairro'],
                ['city', 'Cidade'],
                ['state', 'UF'],
              ].map(([name, label]) => (
                <label className="field" key={name}>
                  <span className="field__label">{label}</span>
                  <input className="field__input" name={name} value={form[name]} onChange={setField} maxLength={name === 'state' ? 2 : undefined} />
                </label>
              ))}
            </div>
          </section>

          <section className="employees-page__section">
            <h2>Financeiro</h2>
            <div className="form-grid">
              <label className="field">
                <span className="field__label">Salário atual</span>
                <MoneyInput className="field__input" value={form.current_salary} onChange={value=>setForm(current=>({...current,current_salary:value}))} disabled={!!standard&&!canAccessPermission(user,'employees.salary_standards.manage')} />
                {standard&&<small>Obtido do padrão de {standard.job_title} em {sectors.find(item=>item.id===standard.sector_id)?.name}.</small>}
              </label>
              {standard&&canAccessPermission(user,'employees.salary_standards.manage')&&form.current_salary&&Number(form.current_salary)!==Number(standard.salary)&&<label className="field"><span className="field__label">Motivo da exceção salarial</span><input className="field__input" name="salary_exception_reason" value={form.salary_exception_reason||''} onChange={setField} required/></label>}
              <label className="field">
                <span className="field__label">Valor do vale alimentação</span>
                <MoneyInput className="field__input" value={form.meal_allowance} onChange={value=>setForm(current=>({...current,meal_allowance:value}))} />
              </label>
              <label className="field"><span className="field__label">Tipo de chave Pix{!canIncomplete&&' *'}</span><select className="field__input" name="pix_key_type" value={form.pix_key_type} onChange={setField} required={!canIncomplete}><option value="">Selecione</option>{pixTypes.map(type=><option key={type}>{type}</option>)}</select></label>
              <label className="field">
                <span className="field__label">Chave Pix{!canIncomplete&&' *'}</span>
                <input className="field__input" name="pix_key" inputMode={['CPF','CNPJ','Celular'].includes(form.pix_key_type)?'numeric':form.pix_key_type==='E-mail'?'email':'text'} value={form.pix_key} onChange={setField} required={!canIncomplete} />
              </label>
            </div>
          </section>

          <div className="employees-page__form-actions">
            <Link className="button" to="/funcionarios">Cancelar</Link>
            <button className="button button_primary" type="submit" disabled={saving}>
              <Save size={18} />
              <span>{saving ? 'Salvando...' : 'Salvar cadastro rápido'}</span>
            </button>
          </div>
        </form>
      )}
    </section>
  );
}
