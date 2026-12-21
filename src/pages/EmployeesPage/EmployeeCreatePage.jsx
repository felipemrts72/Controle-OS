import {commercialToday} from '../../../shared/commercialPayments.js';
import { useEffect, useState } from 'react';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import { Save, Upload } from 'lucide-react';
import { api, getStoredUser } from '../../services/api.js';
import { useToast } from '../../components/ToastProvider/ToastProvider.jsx';
import { canAccessPermission } from '../../utils/permissions.js';
import { maritalStatusOptions, statusLabels } from './employeeUtils.js';
import {MoneyInput} from '../../components/MoneyInput.jsx';
import {formatCpf,formatCnpj,formatPhone,pixTypes} from '../../../shared/employeeInput.js';
import './EmployeesPage.css';

const emptyForm = {
  full_name: '',
  birth_date: '',
  cpf: '',
  rg: '',
  rg_issuer: '',
  rg_state: '',
  rg_issue_date: '',
  phone: '',
  alternate_phone: '',
  email: '',
  marital_status: '',
  spouse_name: '',
  zip_code: '',
  street: '',
  address_number: '',
  complement: '',
  neighborhood: '',
  city: '',
  state: '',
  admission_date: '',
  job_title: '',
  sector_id: '',
  current_salary: '',
  meal_allowance: '0',
  pix_key: '',
  pix_key_type: '',
  employment_status: 'ativo',
  ctps_number: '',
  ctps_series: '',
  ctps_state: '',
  pis_pasep: '',
  voter_registration: '',
  voter_zone: '',
  voter_section: '',
  military_certificate: '',
  notes: '',
};

function RequiredMark() {
  return <span className="employees-page__required">*</span>;
}

export function EmployeeCreatePage() {
  const user = getStoredUser();
  const canIncomplete=canAccessPermission(user,'employees.incomplete.save');
  const canCreate = canAccessPermission(user, 'employees.create');
  const toast = useToast();
  const navigate = useNavigate();
  const [form, setForm] = useState(()=>({...emptyForm,meal_allowance:canIncomplete?'':'0',termination_date:''}));
  const [identityType, setIdentityType] = useState('RG');
  const [identityFile, setIdentityFile] = useState(null);
  const [addressFile, setAddressFile] = useState(null);
  const [saving, setSaving] = useState(false);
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
    const { name } = event.target;let value=event.target.value;
    if(name==='pix_key_type'){setForm(current=>({...current,pix_key_type:value,pix_key:''}));return}
    if(name==='cpf')value=formatCpf(value);
    if(name==='phone'||name==='alternate_phone')value=formatPhone(value);
    if(name==='pix_key')value=form.pix_key_type==='CPF'?formatCpf(value):form.pix_key_type==='CNPJ'?formatCnpj(value):form.pix_key_type==='Celular'?formatPhone(value):value;
    setForm((current) => ({ ...current, [name]: value,...(name==='employment_status'&&value==='desligado'&&!current.termination_date?{termination_date:commercialToday()}:{}) }));
  }

  async function uploadDocument(employeeId, file, documentType) {
    await api.post(`/employees/${employeeId}/documents`, file, {
      headers: {
        'Content-Type': file.type,
        'X-Document-Type': documentType,
        'X-Original-Name': encodeURIComponent(file.name),
      },
    });
  }

  async function save(event) {
    event.preventDefault();
    if (!canIncomplete&&!identityFile) {
      toast.error('Anexe RG ou CNH para concluir o cadastro completo.');
      return;
    }
    if (!canIncomplete&&!addressFile) {
      toast.error('Anexe o comprovante de endereço.');
      return;
    }

    setSaving(true);
    let createdEmployee = null;
    try {
      const response = await api.post('/employees', form);
      createdEmployee = response.data;
      if(identityFile)await uploadDocument(createdEmployee.id, identityFile, identityType);
      if(addressFile)await uploadDocument(createdEmployee.id, addressFile, 'comprovante de endereço');
      if(!canIncomplete)await api.post(`/employees/${createdEmployee.id}/complete-profile`, form);
      toast.success(canIncomplete?'Funcionário salvo. Pendências podem ser completadas na ficha.':'Funcionário cadastrado com ficha completa.');
      navigate(`/funcionarios/${createdEmployee.id}`);
    } catch (error) {
      const suffix = createdEmployee?.id ? ' O funcionário foi salvo como ficha incompleta para evitar perda de dados.' : '';
      toast.error(`${error.response?.data?.message || 'Não foi possível concluir o cadastro completo.'}${suffix}`);
      if (createdEmployee?.id) navigate(`/funcionarios/${createdEmployee.id}?complete=1`);
    } finally {
      setSaving(false);
    }
  }

  const needsSpouse = form.marital_status === 'casado' || form.marital_status === 'união estável';

  return (
    <section className="page employees-page">
      <div className="page__header">
        <div>
          <h1 className="page__title">Novo funcionário</h1>
          <p className="employees-page__subtitle">{canIncomplete?'Nome e CPF são indispensáveis. Dados complementares podem ser concluídos depois.':'Preencha a ficha cadastral completa.'}</p>
        </div>
        <Link className="button" to="/funcionarios">Cancelar</Link>
      </div>

      <form className="panel employees-page__form" onSubmit={save}>
        <section className="employees-page__section">
          <h2>Dados pessoais</h2>
          <div className="form-grid">
            <label className="field"><span className="field__label">Nome completo <RequiredMark /></span><input className="field__input" name="full_name" value={form.full_name} onChange={setField} required /></label>
            <label className="field"><span className="field__label">Data de nascimento {!canIncomplete&&<RequiredMark />}</span><input className="field__input" name="birth_date" type="date" value={form.birth_date} onChange={setField} required={!canIncomplete} /></label>
            <label className="field"><span className="field__label">CPF <RequiredMark /></span><input className="field__input" name="cpf" inputMode="numeric" value={form.cpf} onChange={setField} required /></label>
            <label className="field"><span className="field__label">RG</span><input className="field__input" name="rg" value={form.rg} onChange={setField} /></label>
            <label className="field"><span className="field__label">Órgão expedidor do RG</span><input className="field__input" name="rg_issuer" value={form.rg_issuer} onChange={setField} /></label>
            <label className="field"><span className="field__label">UF do RG</span><input className="field__input" name="rg_state" value={form.rg_state} onChange={setField} maxLength={2} /></label>
            <label className="field"><span className="field__label">Data de emissão do RG</span><input className="field__input" name="rg_issue_date" type="date" value={form.rg_issue_date} onChange={setField} /></label>
            <label className="field"><span className="field__label">Telefone celular {!canIncomplete&&<RequiredMark />}</span><input className="field__input" name="phone" inputMode="tel" value={form.phone} onChange={setField} required={!canIncomplete} /></label>
            <label className="field"><span className="field__label">Telefone alternativo</span><input className="field__input" name="alternate_phone" inputMode="tel" value={form.alternate_phone} onChange={setField} /></label>
            <label className="field"><span className="field__label">E-mail</span><input className="field__input" name="email" type="email" value={form.email} onChange={setField} /></label>
            <label className="field">
              <span className="field__label">Estado civil {!canIncomplete&&<RequiredMark />}</span>
              <select className="field__input" name="marital_status" value={form.marital_status} onChange={setField} required={!canIncomplete}>
                <option value="">Selecione</option>
                {maritalStatusOptions.map((option) => <option key={option} value={option}>{option}</option>)}
              </select>
            </label>
            {needsSpouse && <label className="field"><span className="field__label">Nome do cônjuge {!canIncomplete&&<RequiredMark />}</span><input className="field__input" name="spouse_name" value={form.spouse_name} onChange={setField} required={!canIncomplete} /></label>}
          </div>
        </section>

        <section className="employees-page__section">
          <h2>Endereço</h2>
          <div className="form-grid">
            <label className="field"><span className="field__label">CEP {!canIncomplete&&<RequiredMark />}</span><input className="field__input" name="zip_code" value={form.zip_code} onChange={setField} required={!canIncomplete} /></label>
            <label className="field"><span className="field__label">Logradouro {!canIncomplete&&<RequiredMark />}</span><input className="field__input" name="street" value={form.street} onChange={setField} required={!canIncomplete} /></label>
            <label className="field"><span className="field__label">Número {!canIncomplete&&<RequiredMark />}</span><input className="field__input" name="address_number" value={form.address_number} onChange={setField} required={!canIncomplete} /></label>
            <label className="field"><span className="field__label">Complemento</span><input className="field__input" name="complement" value={form.complement} onChange={setField} /></label>
            <label className="field"><span className="field__label">Bairro {!canIncomplete&&<RequiredMark />}</span><input className="field__input" name="neighborhood" value={form.neighborhood} onChange={setField} required={!canIncomplete} /></label>
            <label className="field"><span className="field__label">Cidade {!canIncomplete&&<RequiredMark />}</span><input className="field__input" name="city" value={form.city} onChange={setField} required={!canIncomplete} /></label>
            <label className="field"><span className="field__label">UF {!canIncomplete&&<RequiredMark />}</span><input className="field__input" name="state" value={form.state} onChange={setField} maxLength={2} required={!canIncomplete} /></label>
          </div>
        </section>

        <section className="employees-page__section">
          <h2>Dados trabalhistas</h2>
          <div className="form-grid">
            <label className="field"><span className="field__label">Data de admissão {!canIncomplete&&<RequiredMark />}</span><input className="field__input" name="admission_date" type="date" value={form.admission_date} onChange={setField} required={!canIncomplete} /></label>
            <label className="field"><span className="field__label">Cargo {!canIncomplete&&<RequiredMark />}</span><input className="field__input" name="job_title" value={form.job_title} onChange={setField} required={!canIncomplete} /></label>
            <label className="field">
              <span className="field__label">Setor</span>
              <select className="field__input" name="sector_id" value={form.sector_id} onChange={setField}>
                <option value="">Não informado</option>
                {sectors.map((sector) => <option key={sector.id} value={sector.id}>{sector.name}</option>)}
              </select>
            </label>
            <label className="field"><span className="field__label">Salário atual {!canIncomplete&&<RequiredMark />}</span><MoneyInput className="field__input" value={form.current_salary} onChange={value=>setForm(current=>({...current,current_salary:value}))} required={!canIncomplete} disabled={!!standard&&!canAccessPermission(user,'employees.salary_standards.manage')}/>{standard&&<small>Obtido do padrão de {standard.job_title} em {sectors.find(item=>item.id===standard.sector_id)?.name}.</small>}</label>
            {standard&&canAccessPermission(user,'employees.salary_standards.manage')&&form.current_salary&&Number(form.current_salary)!==Number(standard.salary)&&<label className="field"><span className="field__label">Motivo da exceção salarial</span><input className="field__input" name="salary_exception_reason" value={form.salary_exception_reason||''} onChange={setField} required={!canIncomplete}/></label>}
            <label className="field"><span className="field__label">Vale alimentação {!canIncomplete&&<RequiredMark />}</span><MoneyInput className="field__input" value={form.meal_allowance} onChange={value=>setForm(current=>({...current,meal_allowance:value}))} required={!canIncomplete} /></label>
            <label className="field"><span className="field__label">Tipo de chave Pix {!canIncomplete&&<RequiredMark />}</span><select className="field__input" name="pix_key_type" value={form.pix_key_type} onChange={setField} required={!canIncomplete}><option value="">Selecione</option>{pixTypes.map(type=><option key={type}>{type}</option>)}</select></label>
            <label className="field"><span className="field__label">Chave Pix {!canIncomplete&&<RequiredMark />}</span><input className="field__input" name="pix_key" inputMode={['CPF','CNPJ','Celular'].includes(form.pix_key_type)?'numeric':form.pix_key_type==='E-mail'?'email':'text'} value={form.pix_key} onChange={setField} required={!canIncomplete} /></label>
            <label className="field">
              <span className="field__label">Situação funcional {!canIncomplete&&<RequiredMark />}</span>
              <select className="field__input" name="employment_status" value={form.employment_status} onChange={setField} required={!canIncomplete}>
                {Object.entries(statusLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </select>
            </label>
            {form.employment_status==='desligado'&&<label className="field"><span>Data de desligamento *</span><input className="field__input" type="date" name="termination_date" required min={form.admission_date||undefined} value={form.termination_date||''} onChange={setField}/></label>}
            <label className="field"><span className="field__label">CTPS número (opcional)</span><input className="field__input" name="ctps_number" value={form.ctps_number} onChange={setField} /></label>
            <label className="field"><span className="field__label">CTPS série (opcional)</span><input className="field__input" name="ctps_series" value={form.ctps_series} onChange={setField} /></label>
            <label className="field"><span className="field__label">CTPS UF (opcional)</span><input className="field__input" name="ctps_state" value={form.ctps_state} onChange={setField} maxLength={2} /></label>
            <label className="field"><span className="field__label">PIS/PASEP (opcional)</span><input className="field__input" name="pis_pasep" value={form.pis_pasep} onChange={setField} /></label>
            <label className="field"><span className="field__label">Título de eleitor {!canIncomplete&&<RequiredMark />}</span><input className="field__input" name="voter_registration" value={form.voter_registration} onChange={setField} required={!canIncomplete} /></label>
            <label className="field"><span className="field__label">Zona eleitoral {!canIncomplete&&<RequiredMark />}</span><input className="field__input" name="voter_zone" value={form.voter_zone} onChange={setField} required={!canIncomplete} /></label>
            <label className="field"><span className="field__label">Seção eleitoral {!canIncomplete&&<RequiredMark />}</span><input className="field__input" name="voter_section" value={form.voter_section} onChange={setField} required={!canIncomplete} /></label>
            <label className="field"><span className="field__label">Certificado militar</span><input className="field__input" name="military_certificate" value={form.military_certificate} onChange={setField} /></label>
          </div>
          <label className="field">
            <span className="field__label">Observações</span>
            <textarea className="field__input" name="notes" rows={3} value={form.notes} onChange={setField} />
          </label>
        </section>

        <section className="employees-page__section">
          <h2>Documentos obrigatórios</h2>
          <div className="form-grid">
            <label className="field">
              <span className="field__label">Tipo de identificação {!canIncomplete&&<RequiredMark />}</span>
              <select className="field__input" value={identityType} onChange={(event) => setIdentityType(event.target.value)}>
                <option value="RG">RG</option>
                <option value="CNH">CNH</option>
              </select>
            </label>
            <label className="field">
              <span className="field__label">Arquivo RG ou CNH {!canIncomplete&&<RequiredMark />}</span>
              <input className="field__input" type="file" accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png" onChange={(event) => setIdentityFile(event.target.files?.[0] || null)} required={!canIncomplete} />
            </label>
            <label className="field">
              <span className="field__label">Comprovante de endereço {!canIncomplete&&<RequiredMark />}</span>
              <input className="field__input" type="file" accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png" onChange={(event) => setAddressFile(event.target.files?.[0] || null)} required={!canIncomplete} />
            </label>
          </div>
          <p className="employees-page__hint"><Upload size={16} /> Os arquivos são enviados para endpoint protegido após a criação do registro.</p>
        </section>

        <div className="employees-page__form-actions">
          <Link className="button" to="/funcionarios">Cancelar</Link>
          <button className="button button_primary" type="submit" disabled={saving}>
            <Save size={18} />
            <span>{saving ? 'Salvando...' : canIncomplete?'Salvar funcionário':'Salvar funcionário completo'}</span>
          </button>
        </div>
      </form>
    </section>
  );
}
