import {commercialToday} from '../../../shared/commercialPayments.js';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useParams, useSearchParams } from 'react-router-dom';
import { Download, Save, Upload } from 'lucide-react';
import { api, getStoredUser } from '../../services/api.js';
import { useToast } from '../../components/ToastProvider/ToastProvider.jsx';
import { canAccessPermission } from '../../utils/permissions.js';
import { downloadAuthenticatedFile } from '../../utils/downloadAuthenticatedFile.js';
import { documentTypes, formatCpf, formatDate, formatMoney, isValidCpf, maritalStatusOptions, maskCpf, statusLabels, toDateInput } from './employeeUtils.js';
import { PendingReportModal } from './PendingReportModal.jsx';
import {MoneyInput} from '../../components/MoneyInput.jsx';
import {formatPhone as maskPhone,formatCpf as maskCpfInput,formatCnpj,pixTypes} from '../../../shared/employeeInput.js';
import './EmployeesPage.css';

const tabs = ['Resumo', 'Férias', 'Dados pessoais', 'Endereço', 'Dados trabalhistas', 'Dependentes', 'Documentos', 'Histórico salarial', 'Histórico de vale alimentação', 'Vales', 'Auditoria'];

const editableFields = [
  'full_name', 'birth_date', 'cpf', 'rg', 'rg_issuer', 'rg_state', 'rg_issue_date', 'phone', 'alternate_phone', 'email',
  'marital_status', 'spouse_name', 'zip_code', 'street', 'address_number', 'complement', 'neighborhood', 'city', 'state',
  'admission_date', 'job_title', 'sector_id', 'current_salary', 'meal_allowance', 'pix_key', 'pix_key_type','employment_status', 'termination_date', 'notes', 'ctps_number', 'ctps_series',
  'ctps_state', 'pis_pasep', 'voter_registration', 'voter_zone', 'voter_section', 'military_certificate',
];

function emptyEmployeeForm() {
  return Object.fromEntries(editableFields.map((field) => [field, '']));
}

function emptyDependentForm() {
  return {
    full_name: '',
    relationship: '',
    birth_date: '',
    identification_type: 'cpf',
    identification_number: '',
    notes: '',
  };
}

function SectionFields({ form, setField, disabled, fields }) {
  return (
    <div className="form-grid">
      {fields.map((field) => (
        <label className="field" key={field.name}>
          <span className="field__label">{field.label}</span>
          {field.type === 'select' ? (
            <select className="field__input" name={field.name} value={form[field.name] || ''} onChange={setField} disabled={disabled}>
              <option value="">Selecione</option>
              {field.options.map((option) => <option key={option.value || option} value={option.value || option}>{option.label || option}</option>)}
            </select>
          ) : field.type === 'money' ? (
            <MoneyInput className="field__input" value={form[field.name]} onChange={value=>setField({target:{name:field.name,value,type:'text'}})} disabled={disabled||field.disabled}/>
          ) : field.type === 'textarea' ? (
            <textarea className="field__input" name={field.name} rows={4} value={form[field.name] || ''} onChange={setField} disabled={disabled} />
          ) : (
            <input className="field__input" name={field.name} type={field.type || 'text'} inputMode={field.inputMode} maxLength={field.maxLength} value={form[field.name] || ''} onChange={setField} disabled={disabled||field.disabled} required={field.required} min={field.min} />
          )}
        </label>
      ))}
    </div>
  );
}

export function EmployeeDetailPage() {
  const location=useLocation();
  const { id } = useParams();
  const [searchParams] = useSearchParams();
  const toast = useToast();
  const user = getStoredUser();
  const canEdit = canAccessPermission(user, 'employees.edit') || canAccessPermission(user, 'employees.manage');
  const canSalaryView = canAccessPermission(user, 'employees.salary.view');
  const canSalaryManage = canAccessPermission(user, 'employees.salary.manage') || canAccessPermission(user, 'employees.manage');
  const canStandardManage=canAccessPermission(user,'employees.salary_standards.manage');
  const canMealView = canAccessPermission(user, 'employees.meal_allowance.view');
  const canMealManage = canAccessPermission(user, 'employees.meal_allowance.manage') || canAccessPermission(user, 'employees.manage');
  const canDependentsView = canAccessPermission(user, 'employees.dependents.view');
  const canDependentsManage = canAccessPermission(user, 'employees.dependents.manage') || canAccessPermission(user, 'employees.manage');
  const canDocumentsView = canAccessPermission(user, 'employees.documents.view');
  const canDocumentsManage = canAccessPermission(user, 'employees.documents.manage') || canAccessPermission(user, 'employees.manage');
  const canPrint = canAccessPermission(user, 'employees.profile.print');
  const canAdvancesView = canAccessPermission(user, 'advances.view');
  const canVacationsView = canAccessPermission(user, 'vacations.view');
  const canVacationDocumentsView = canAccessPermission(user, 'vacations.documents.view');
  const canAudit = canEdit;

  const [activeTab, setActiveTab] = useState(searchParams.get('complete') ? 'Dados pessoais' : 'Resumo');
  const [completeMode, setCompleteMode] = useState(Boolean(searchParams.get('complete')));
  const [employee, setEmployee] = useState(null);
  const tabsRef=useRef(null);
  useEffect(()=>{const list=tabsRef.current,tab=list?.querySelector('[aria-selected="true"]');if(!tab)return;const a=list.getBoundingClientRect(),b=tab.getBoundingClientRect();if(b.left<a.left||b.right>a.right)list.scrollTo({left:list.scrollLeft+b.left-a.left-(a.width-b.width)/2,behavior:'smooth'})},[activeTab,employee]);
  const [vacations, setVacations] = useState(null);
  const [form, setForm] = useState(emptyEmployeeForm());
  const [saving, setSaving] = useState(false);
  const [salaryHistory, setSalaryHistory] = useState([]);
  const [mealHistory, setMealHistory] = useState([]);
  const [dependents, setDependents] = useState([]);
  const [documents, setDocuments] = useState([]);
  const [audit, setAudit] = useState([]);
  const [advanceProfile, setAdvanceProfile] = useState(null);
  const [dependentForm, setDependentForm] = useState(emptyDependentForm);
  const [salaryForm, setSalaryForm] = useState({ salary: '', effective_from: '', reason: '' });
  const [mealForm, setMealForm] = useState({ amount: '', effective_from: '', reason: '' });
  const [documentForm, setDocumentForm] = useState({ document_type: 'RG', dependent_id: '', file: null });
  const [sectors, setSectors] = useState([]);
  const [standard,setStandard]=useState(null),[applyStandard,setApplyStandard]=useState(false),[salaryEffective,setSalaryEffective]=useState(''),[salaryExceptionReason,setSalaryExceptionReason]=useState('');
  const [pendingReportModalOpen, setPendingReportModalOpen] = useState(false);
  const [pendingReportEmployees, setPendingReportEmployees] = useState([]);
  const [loadingPendingReport, setLoadingPendingReport] = useState(false);
  const [downloadingPendingReport, setDownloadingPendingReport] = useState(false);
  useEffect(() => { if (activeTab === 'Férias' && canVacationsView) api.get(`/vacations/employees/${id}`).then((response) => setVacations(response.data)).catch(() => toast.error('Não foi possível carregar as férias.')); }, [activeTab, canVacationsView, id]);

  async function loadEmployee() {
    const response = await api.get(`/employees/${id}`);
    setEmployee(response.data);
    setForm({
      ...emptyEmployeeForm(),
      ...Object.fromEntries(editableFields.map((field) => [field, ['birth_date', 'rg_issue_date', 'admission_date','termination_date'].includes(field) ? toDateInput(response.data[field]) : field==='cpf'?maskCpfInput(response.data[field]):['phone','alternate_phone'].includes(field)?maskPhone(response.data[field]):response.data[field] ?? ''])),
    });
    setSalaryForm((current) => ({ ...current, salary: response.data.current_salary ?? '' }));
    setMealForm((current) => ({ ...current, amount: response.data.meal_allowance ?? '' }));
  }

  async function loadRelated() {
    const calls = [];
    if (canSalaryView) calls.push(api.get(`/employees/${id}/salary-history`).then((response) => setSalaryHistory(response.data)));
    if (canMealView) calls.push(api.get(`/employees/${id}/meal-allowance-history`).then((response) => setMealHistory(response.data)));
    if (canDependentsView) calls.push(api.get(`/employees/${id}/dependents`).then((response) => setDependents(response.data)));
    if (canDocumentsView) calls.push(api.get(`/employees/${id}/documents`).then((response) => setDocuments(response.data)));
    if (canAdvancesView) calls.push(api.get(`/employees/${id}/advances`).then((response) => setAdvanceProfile(response.data)));
    if (canAudit) calls.push(api.get(`/employees/${id}/audit`).then((response) => setAudit(response.data)));
    await Promise.all(calls);
  }

  useEffect(() => {
    Promise.all([loadEmployee(), loadRelated()]).catch(() => toast.error('Não foi possível carregar a ficha do funcionário.'));
  }, [id]);

  useEffect(() => {
    api.get('/sectors')
      .then((response) => setSectors(response.data))
      .catch(() => toast.error('Não foi possível carregar os setores.'));
  }, []);
  useEffect(()=>{let active=true;if(!form.job_title||!form.sector_id){setStandard(null);return}api.get('/employees/salary-standards/match',{params:{job_title:form.job_title,sector_id:form.sector_id}}).then(r=>active&&setStandard(r.data)).catch(()=>active&&setStandard(null));return()=>{active=false}},[form.job_title,form.sector_id]);

  function setField(event) {
    const { name, value, type, checked } = event.target;
    if(name==='pix_key_type'){setForm(current=>({...current,pix_key_type:value,pix_key:''}));return}
    const masked=name==='cpf'?maskCpfInput(value):name==='phone'||name==='alternate_phone'?maskPhone(value):name==='pix_key'?form.pix_key_type==='CPF'?maskCpfInput(value):form.pix_key_type==='CNPJ'?formatCnpj(value):form.pix_key_type==='Celular'?maskPhone(value):value:value;
    setForm((current) => ({ ...current, [name]: type === 'checkbox' ? checked : masked,...(name==='employment_status'&&value==='desligado'&&current.employment_status!=='desligado'?{termination_date:commercialToday()}:{}) }));
  }

  function buildEmployeePayload() {
    const payload = { ...form };
    if (!canSalaryManage) delete payload.current_salary;
    payload.apply_standard_salary=applyStandard;
    payload.salary_effective_from=salaryEffective||undefined;
    payload.salary_exception_reason=salaryExceptionReason||undefined;
    if (!canMealManage) delete payload.meal_allowance;
    return payload;
  }

  async function saveEmployee(event) {
    event.preventDefault();
    setSaving(true);
    try {
      const response = await api.put(`/employees/${id}`, buildEmployeePayload());
      setEmployee(response.data);
      await loadEmployee();
      toast.success('Alterações salvas.');
      await loadRelated();
    } catch (error) {
      toast.error(error.response?.data?.message || 'Não foi possível salvar a ficha.');
    } finally {
      setSaving(false);
    }
  }

  async function completeProfile(event) {
    event.preventDefault();
    setSaving(true);
    try {
      const response = await api.post(`/employees/${id}/complete-profile`, buildEmployeePayload());
      setEmployee(response.data);
      setCompleteMode(false);
      toast.success('Ficha cadastral concluída.');
      await loadEmployee();
      await loadRelated();
    } catch (error) {
      toast.error(error.response?.data?.message || 'Não foi possível concluir a ficha.');
    } finally {
      setSaving(false);
    }
  }

  async function saveSalary(event) {
    event.preventDefault();
    try {
      await api.post(`/employees/${id}/salary`, salaryForm);
      toast.success('Salário atualizado com histórico.');
      await loadEmployee();
      await loadRelated();
    } catch (error) {
      toast.error(error.response?.data?.message || 'Não foi possível atualizar o salário.');
    }
  }

  async function saveMeal(event) {
    event.preventDefault();
    try {
      await api.post(`/employees/${id}/meal-allowance`, mealForm);
      toast.success('Vale alimentação atualizado com histórico.');
      await loadEmployee();
      await loadRelated();
    } catch (error) {
      toast.error(error.response?.data?.message || 'Não foi possível atualizar o vale alimentação.');
    }
  }

  async function saveDependent(event) {
    event.preventDefault();
    if (dependentForm.identification_type === 'cpf' && dependentForm.identification_number && !isValidCpf(dependentForm.identification_number)) {
      toast.error('Informe um CPF válido para o dependente.');
      return;
    }
    try {
      await api.post(`/employees/${id}/dependents`, dependentForm);
      setDependentForm(emptyDependentForm());
      toast.success('Dependente adicionado.');
      await loadRelated();
    } catch (error) {
      toast.error(error.response?.data?.message || 'Não foi possível salvar o dependente.');
    }
  }

  async function removeDependent(dependentId) {
    try {
      await api.delete(`/employees/${id}/dependents/${dependentId}`);
      toast.success('Dependente removido.');
      await loadRelated();
    } catch (error) {
      toast.error(error.response?.data?.message || 'Não foi possível remover o dependente.');
    }
  }

  async function uploadDoc(event) {
    event.preventDefault();
    if (!documentForm.file) return;
    try {
      await api.post(`/employees/${id}/documents`, documentForm.file, {
        headers: {
          'Content-Type': documentForm.file.type,
          'X-Document-Type': documentForm.document_type,
          'X-Original-Name': encodeURIComponent(documentForm.file.name),
          ...(documentForm.dependent_id ? { 'X-Dependent-Id': documentForm.dependent_id } : {}),
        },
      });
      setDocumentForm({ document_type: 'RG', dependent_id: '', file: null });
      toast.success('Documento anexado com segurança.');
      await loadRelated();
    } catch (error) {
      toast.error(error.response?.data?.message || 'Não foi possível anexar o documento.');
    }
  }

  async function removeDoc(documentId) {
    try {
      await api.delete(`/employees/${id}/documents/${documentId}`);
      toast.success('Documento removido.');
      await loadRelated();
    } catch (error) {
      toast.error(error.response?.data?.message || 'Não foi possível remover o documento.');
    }
  }

  async function openDoc(document) {
    try {
      const response = await api.get(`/employees/${id}/documents/${document.id}`, { responseType: 'blob' });
      const url = URL.createObjectURL(response.data);
      window.open(url, '_blank', 'noopener,noreferrer');
      setTimeout(() => URL.revokeObjectURL(url), 60000);
    } catch (error) {
      toast.error(error.response?.data?.message || 'Não foi possível abrir o documento.');
    }
  }

  async function printProfile() {
    try {
      await downloadAuthenticatedFile(`/employees/${id}/profile-pdf`, 'ficha-cadastral-funcionario.pdf');
    } catch (error) {
      toast.error(error.response?.data?.message || 'Não foi possível gerar a ficha para impressão.');
    }
  }

  async function openIncompleteReport() {
    setPendingReportModalOpen(true);
    setLoadingPendingReport(true);
    try {
      const response = await api.get(`/employees/${id}/incomplete-report`);
      setPendingReportEmployees([response.data]);
    } catch (error) {
      setPendingReportModalOpen(false);
      toast.error(error.response?.data?.message || 'Não foi possível carregar as pendências cadastrais.');
    } finally {
      setLoadingPendingReport(false);
    }
  }

  async function downloadIncompleteReport(pendingTypes) {
    setDownloadingPendingReport(true);
    try {
      await downloadAuthenticatedFile(`/employees/${id}/incomplete-report-pdf`, 'ficha-incompleta-funcionario.pdf', {
        method: 'post',
        data: { pending_types: pendingTypes },
      });
      setPendingReportModalOpen(false);
    } catch (error) {
      toast.error(error.response?.data?.message || 'Não foi possível gerar o relatório de pendências.');
    } finally {
      setDownloadingPendingReport(false);
    }
  }

  const visibleTabs = useMemo(() => tabs.filter((tab) => {
    if (tab === 'Dependentes') return canDependentsView;
    if (tab === 'Documentos') return canDocumentsView;
    if (tab === 'Histórico salarial') return canSalaryView;
    if (tab === 'Histórico de vale alimentação') return canMealView;
    if (tab === 'Vales') return canAdvancesView;
    if (tab === 'Férias') return canVacationsView;
    if (tab === 'Auditoria') return canAudit;
    return true;
  }), [canAdvancesView, canAudit, canDependentsView, canDocumentsView, canMealView, canSalaryView, canVacationsView]);

  const missingForCompletion = useMemo(() => {
    const required = [
      ['full_name', 'Nome completo'],
      ['birth_date', 'Data de nascimento'],
      ['cpf', 'CPF'],
      ['phone', 'Telefone celular'],
      ['marital_status', 'Estado civil'],
      ['zip_code', 'CEP'],
      ['street', 'Logradouro'],
      ['address_number', 'Número'],
      ['neighborhood', 'Bairro'],
      ['city', 'Cidade'],
      ['state', 'UF'],
      ['admission_date', 'Data de admissão'],
      ['job_title', 'Cargo'],
      ['current_salary', 'Salário atual'],
      ['pix_key','Chave Pix'],
      ['pix_key_type','Tipo de chave Pix'],
      ['meal_allowance', 'Vale alimentação informado'],
      ['employment_status', 'Situação funcional'],
      ['voter_registration', 'Título de eleitor'],
      ['voter_zone', 'Zona eleitoral'],
      ['voter_section', 'Seção eleitoral'],
    ];
    const missing = required.filter(([field]) => form[field] === null || form[field] === undefined || String(form[field]).trim() === '').map(([, label]) => label);
    if ((form.marital_status === 'casado' || form.marital_status === 'união estável') && !form.spouse_name) missing.push('Nome do cônjuge');
    const documentTypesForEmployee = documents.map((document) => String(document.document_type || '').toLowerCase());
    const hasIdentity = documentTypesForEmployee.some((type) => type === 'rg' || type === 'cnh') || (form.rg && form.rg_issuer && form.rg_state);
    const hasAddress = documentTypesForEmployee.some((type) => type.includes('comprovante') && type.includes('endereço'));
    if (!hasIdentity) missing.push('RG completo ou documento RG/CNH anexado');
    if (!hasAddress) missing.push('Comprovante de endereço anexado');
    return missing;
  }, [documents, form]);

  if (!employee) return <section className="page"><div className="panel">Carregando ficha...</div></section>;

  return (
    <section className="page employees-page">
      <div className="page__header employees-page__detail-header">
        <div>
          <Link className="employees-page__back" to={location.state?.from||'/funcionarios'} state={{restoreScroll:location.state?.scrollY}}>Funcionários</Link>
          <h1 className="page__title">{employee.full_name}</h1>
          <div className="employees-page__meta">
            <span className={`employees-page__status employees-page__status_${employee.employment_status}`}>{statusLabels[employee.employment_status] || employee.employment_status}</span>
            {!employee.profile_completed && <span className="employees-page__badge">Cadastro incompleto</span>}
          </div>
        </div>
        <div className="page__actions">
          {!employee.profile_completed && canEdit && <button className="button" type="button" onClick={() => { setCompleteMode(true); setActiveTab('Dados pessoais'); }}>Completar ficha cadastral</button>}
          {canPrint && employee.profile_completed && <button className="button button_primary" type="button" onClick={printProfile}><Download size={18} /><span>Baixar ficha cadastral</span></button>}
          {canPrint && <button className="button" type="button" onClick={openIncompleteReport} disabled={loadingPendingReport || downloadingPendingReport}><Download size={18} /><span>{loadingPendingReport ? 'Carregando...' : 'Relatório de pendências'}</span></button>}
        </div>
      </div>

      <PendingReportModal
        open={pendingReportModalOpen}
        title="Relatório de pendências"
        employees={pendingReportEmployees}
        loading={loadingPendingReport}
        generating={downloadingPendingReport}
        onCancel={() => setPendingReportModalOpen(false)}
        onGenerate={downloadIncompleteReport}
      />

      {completeMode && !employee.profile_completed && (
        <div className="panel employees-page__completion">
          <h2>Faltam {missingForCompletion.length} itens para concluir a ficha</h2>
          {missingForCompletion.length ? (
            <ul>
              {missingForCompletion.map((item) => <li key={item}>{item}</li>)}
            </ul>
          ) : (
            <p>Todos os requisitos aparentes foram preenchidos. Confirme para validar no servidor.</p>
          )}
          <button className="button button_primary" type="button" onClick={completeProfile} disabled={saving}>
            {saving ? 'Validando...' : 'Concluir ficha cadastral'}
          </button>
        </div>
      )}

      <div className="employees-page__tabs" ref={tabsRef} role="tablist" aria-label="Ficha cadastral">
        {visibleTabs.map((tab) => (
          <button key={tab} role="tab" aria-selected={activeTab===tab} className={activeTab === tab ? 'employees-page__tab employees-page__tab_active' : 'employees-page__tab'} type="button" onClick={() => setActiveTab(tab)}>
            {tab}
          </button>
        ))}
      </div>

      {activeTab === 'Resumo' && (
        <div className="panel employees-page__summary">
          <div><span>CPF</span><strong>{formatCpf(employee.cpf)}</strong></div>
          <div><span>Cargo</span><strong>{employee.job_title || '-'}</strong></div>
          <div><span>Setor</span><strong>{employee.sector_name ? `${employee.sector_name}${employee.sector_is_active === false ? ' — inativo' : ''}` : 'Não informado'}</strong></div>
          {employee.employment_status==='desligado'&&<div><span>Desligamento</span><strong>{employee.termination_date?formatDate(employee.termination_date):'Não informado'}</strong></div>}<div><span>Admissão</span><strong>{formatDate(employee.admission_date)}</strong></div>
          <div><span>Salário atual</span><strong>{formatMoney(employee.current_salary)}</strong></div>
          {employee.salary_exception_reason&&<div><span>Regra salarial</span><strong>Personalizado · {employee.salary_exception_reason}</strong></div>}
          <div><span>Vale alimentação</span><strong>{formatMoney(employee.meal_allowance)}</strong></div>
          <div><span>Chave Pix</span><strong>{employee.pix_key_type?employee.pix_key_type+' · ':''}{employee.pix_key || '-'}</strong></div>
          <div><span>Telefone</span><strong>{employee.phone?maskPhone(employee.phone):'-'}</strong></div>
          <div><span>Endereço</span><strong>{[employee.street, employee.address_number, employee.neighborhood, employee.city, employee.state].filter(Boolean).join(', ') || '-'}</strong></div>
        </div>
      )}

      {activeTab === 'Férias' && <div className="panel employees-page__stack"><h2>Férias por período aquisitivo</h2>{!vacations && <p>Carregando férias...</p>}{vacations?.periods.map((period) => <article className="employees-page__vacation" key={period.id}><h3>{formatDate(period.acquisition_start)} a {formatDate(period.acquisition_end)} · {period.status}</h3><p>Concessivo: {formatDate(period.concession_start)} a {formatDate(period.concession_end)}</p><p>Direito: {period.entitlement ?? 'A apurar'} · Gozados: {period.taken} · Programados: {period.planned} · Abono: {period.bonus} · Livre: {period.free_balance ?? 'A apurar'}</p>{period.alerts?.map((alert) => <p className="employees-page__vacation-alert" key={alert}>{alert}</p>)}{period.leaves.map((leave) => <p key={leave.id}>{formatDate(leave.start_date)} a {formatDate(leave.end_date)} · {leave.days} dias · {leave.status} · abono {leave.bonus_days || 0}{canVacationDocumentsView && <> · <Link to={`/ferias/${id}?period=${period.id}&leave=${leave.id}`}>{leave.document_count} documento(s)</Link></>}</p>)}<Link to={`/ferias/${id}?period=${period.id}`}>Abrir período de férias</Link></article>)}</div>}

      {['Dados pessoais', 'Endereço', 'Dados trabalhistas'].includes(activeTab) && (
        <form className="panel employees-page__form" onSubmit={saveEmployee}>
          {activeTab === 'Dados pessoais' && (
            <SectionFields disabled={!canEdit} form={form} setField={setField} fields={[
              { name: 'full_name', label: 'Nome completo' },
              { name: 'birth_date', label: 'Data de nascimento', type: 'date' },
              { name: 'cpf', label: 'CPF' },
              { name: 'rg', label: 'RG' },
              { name: 'rg_issuer', label: 'Órgão expedidor do RG' },
              { name: 'rg_state', label: 'UF do RG', maxLength: 2 },
              { name: 'rg_issue_date', label: 'Data de emissão do RG', type: 'date' },
              { name: 'phone', label: 'Telefone celular',inputMode:'tel' },
              { name: 'alternate_phone', label: 'Telefone alternativo',inputMode:'tel' },
              { name: 'email', label: 'E-mail' },
              { name: 'marital_status', label: 'Estado civil', type: 'select', options: maritalStatusOptions },
              ...(form.marital_status === 'casado' || form.marital_status === 'união estável' ? [{ name: 'spouse_name', label: 'Nome do cônjuge' }] : []),
            ]} />
          )}
          {activeTab === 'Endereço' && (
            <SectionFields disabled={!canEdit} form={form} setField={setField} fields={[
              { name: 'zip_code', label: 'CEP' },
              { name: 'street', label: 'Logradouro' },
              { name: 'address_number', label: 'Número' },
              { name: 'complement', label: 'Complemento' },
              { name: 'neighborhood', label: 'Bairro' },
              { name: 'city', label: 'Cidade' },
              { name: 'state', label: 'UF', maxLength: 2 },
            ]} />
          )}
          {activeTab === 'Dados trabalhistas' && (
            <>
              <SectionFields disabled={!canEdit} form={form} setField={setField} fields={[
                { name: 'admission_date', label: 'Data de admissão', type: 'date' },
                { name: 'job_title', label: 'Cargo' },
                {
                  name: 'sector_id',
                  label: 'Setor',
                  type: 'select',
                  options: sectors
                    .filter((sector) => sector.is_active !== false || sector.id === employee.sector_id)
                    .map((sector) => ({ value: sector.id, label: `${sector.name}${sector.is_active === false ? ' — inativo' : ''}` })),
                },
                ...(canSalaryManage ? [{ name: 'current_salary', label: 'Salário atual', type: 'money',disabled:!!standard&&!canStandardManage }] : []),
                ...(canMealManage ? [{ name: 'meal_allowance', label: 'Vale-alimentação', type: 'money' }] : []),
                { name: 'pix_key_type',label:'Tipo de chave Pix',type:'select',options:pixTypes },
                { name: 'pix_key', label: 'Chave Pix',inputMode:['CPF','CNPJ','Celular'].includes(form.pix_key_type)?'numeric':form.pix_key_type==='E-mail'?'email':'text' },
                ...(form.employment_status==='desligado'?[{name:'termination_date',label:'Data de desligamento',type:'date',min:form.admission_date||undefined,required:employee.employment_status!=='desligado'}]:[]),
                { name: 'employment_status', label: 'Situação funcional', type: 'select', options: Object.entries(statusLabels).map(([value, label]) => ({ value, label })) },
                { name: 'ctps_number', label: 'CTPS número (opcional)' },
                { name: 'ctps_series', label: 'CTPS série (opcional)' },
                { name: 'ctps_state', label: 'CTPS UF (opcional)', maxLength: 2 },
                { name: 'pis_pasep', label: 'PIS/PASEP (opcional)' },
                { name: 'voter_registration', label: 'Título de eleitor' },
                { name: 'voter_zone', label: 'Zona eleitoral' },
                { name: 'voter_section', label: 'Seção eleitoral' },
                { name: 'military_certificate', label: 'Certificado militar' },
                { name: 'notes', label: 'Observações', type: 'textarea' },
              ]} />
              {standard&&<div className="employees-page__salary-standard"><strong>Padrão do cargo e setor: {formatMoney(standard.salary)}</strong><p>Salário atual: {formatMoney(employee.current_salary)} · {form.job_title} · {sectors.find(item=>item.id===form.sector_id)?.name}</p>{employee.salary_exception_reason&&<p>Salário personalizado: {employee.salary_exception_reason}</p>}{Number(standard.salary)<Number(employee.current_salary)&&<p>O padrão é inferior ao salário atual. O salário será preservado.</p>}{Number(standard.salary)>Number(employee.current_salary)&&canStandardManage&&<label><input type="checkbox" checked={applyStandard} onChange={e=>setApplyStandard(e.target.checked)}/>Aplicar padrão salarial com autorização administrativa</label>}{applyStandard&&<label>Vigência<input type="date" value={salaryEffective} onChange={e=>setSalaryEffective(e.target.value)}/></label>}{canStandardManage&&form.current_salary&&Number(form.current_salary)!==Number(standard.salary)&&<label>Motivo da exceção salarial<input value={salaryExceptionReason} onChange={e=>setSalaryExceptionReason(e.target.value)}/></label>}</div>}
            </>
          )}
          {canEdit && <button className="button button_primary employees-page__save" type="submit" disabled={saving}><Save size={18} /><span>{saving ? 'Salvando...' : 'Salvar ficha'}</span></button>}
        </form>
      )}

      {activeTab === 'Dependentes' && (
        <div className="panel employees-page__stack">
          {canDependentsManage && (
            <form className="employees-page__inline-form employees-page__dependent-form" onSubmit={saveDependent}>
              <label className="field">
                <span className="field__label">Nome completo</span>
                <input className="field__input" value={dependentForm.full_name} onChange={(event) => setDependentForm({ ...dependentForm, full_name: event.target.value })} required />
              </label>
              <label className="field">
                <span className="field__label">Parentesco</span>
                <input className="field__input" value={dependentForm.relationship} onChange={(event) => setDependentForm({ ...dependentForm, relationship: event.target.value })} />
              </label>
              <label className="field">
                <span className="field__label">Data de nascimento</span>
                <input className="field__input" type="date" value={dependentForm.birth_date} onChange={(event) => setDependentForm({ ...dependentForm, birth_date: event.target.value })} />
              </label>
              <div className="employees-page__dependent-identification">
                <fieldset className="employees-page__identification-type">
                  <legend className="field__label">Tipo de identificação</legend>
                  <label><input type="radio" name="dependent-identification-type" value="cpf" checked={dependentForm.identification_type === 'cpf'} onChange={(event) => setDependentForm({ ...dependentForm, identification_type: event.target.value, identification_number: '' })} /> CPF</label>
                  <label><input type="radio" name="dependent-identification-type" value="matricula" checked={dependentForm.identification_type === 'matricula'} onChange={(event) => setDependentForm({ ...dependentForm, identification_type: event.target.value, identification_number: '' })} /> Matrícula</label>
                </fieldset>
                <label className="field">
                  <span className="field__label">Número da identificação</span>
                  <input
                    className="field__input"
                    inputMode={dependentForm.identification_type === 'cpf' ? 'numeric' : 'text'}
                    maxLength={dependentForm.identification_type === 'cpf' ? 14 : undefined}
                    value={dependentForm.identification_number}
                    onChange={(event) => setDependentForm({
                      ...dependentForm,
                      identification_number: dependentForm.identification_type === 'cpf' ? maskCpf(event.target.value) : event.target.value,
                    })}
                  />
                </label>
              </div>
              <button className="button button_primary employees-page__dependent-submit" type="submit">Adicionar</button>
            </form>
          )}
          {dependents.map((dependent) => (
            <div className="employees-page__row" key={dependent.id}>
              <div>
                <strong>{dependent.full_name}</strong>
                <span>{dependent.relationship || 'Parentesco não informado'} · {formatDate(dependent.birth_date)}</span>
                <span>{dependent.identification_type === 'matricula' ? 'Matrícula' : 'CPF'}: {dependent.identification_number ? (dependent.identification_type === 'cpf' ? formatCpf(dependent.identification_number) : dependent.identification_number) : 'Não informado'}</span>
              </div>
              {canDependentsManage && <button className="button button_danger" type="button" onClick={() => removeDependent(dependent.id)}>Remover</button>}
            </div>
          ))}
          {!dependents.length && <p>Nenhum dependente cadastrado.</p>}
        </div>
      )}

      {activeTab === 'Documentos' && (
        <div className="panel employees-page__stack">
          {canDocumentsManage && (
            <form className="employees-page__inline-form" onSubmit={uploadDoc}>
              <select className="field__input" value={documentForm.document_type} onChange={(event) => setDocumentForm({ ...documentForm, document_type: event.target.value })}>
                {documentTypes.map((type) => <option key={type} value={type}>{type}</option>)}
              </select>
              <select className="field__input" value={documentForm.dependent_id} onChange={(event) => setDocumentForm({ ...documentForm, dependent_id: event.target.value })}>
                <option value="">Documento do funcionário</option>
                {dependents.map((dependent) => <option key={dependent.id} value={dependent.id}>{dependent.full_name}</option>)}
              </select>
              <input className="field__input" type="file" accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png" onChange={(event) => setDocumentForm({ ...documentForm, file: event.target.files?.[0] || null })} required />
              <button className="button button_primary" type="submit"><Upload size={18} /><span>Anexar</span></button>
            </form>
          )}
          {documents.map((document) => (
            <div className="employees-page__row" key={document.id}>
              <div><strong>{document.document_type}</strong><span>{decodeURIComponent(document.original_name)} · {Math.ceil(Number(document.size_bytes) / 1024)} KB</span></div>
              <div className="employees-page__row-actions">
                <button className="button" type="button" onClick={() => openDoc(document)}><Download size={18} /><span>Abrir</span></button>
                {canDocumentsManage && <button className="button button_danger" type="button" onClick={() => removeDoc(document.id)}>Remover</button>}
              </div>
            </div>
          ))}
          {!documents.length && <p>Nenhum documento anexado.</p>}
        </div>
      )}

      {activeTab === 'Histórico salarial' && (
        <div className="panel employees-page__stack">
          {canSalaryManage && (
            <form className="employees-page__inline-form" onSubmit={saveSalary}>
              <MoneyInput className="field__input" value={salaryForm.salary} onChange={value=>setSalaryForm({...salaryForm,salary:value})} required disabled={!!standard&&!canStandardManage}/>
              <input className="field__input" type="date" value={salaryForm.effective_from} onChange={(event) => setSalaryForm({ ...salaryForm, effective_from: event.target.value })} />
              <input className="field__input" placeholder="Motivo" value={salaryForm.reason} onChange={(event) => setSalaryForm({ ...salaryForm, reason: event.target.value })} />
              <button className="button button_primary" type="submit">Atualizar salário</button>
            </form>
          )}
          {salaryHistory.map((item) => <div className="employees-page__row" key={item.id}><div><strong>{formatMoney(item.salary)}</strong><span>Vigência: {formatDate(item.effective_from)} · Anterior: {formatMoney(item.previous_salary)}</span></div></div>)}
        </div>
      )}

      {activeTab === 'Histórico de vale alimentação' && (
        <div className="panel employees-page__stack">
          {canMealManage && (
            <form className="employees-page__inline-form" onSubmit={saveMeal}>
              <MoneyInput className="field__input" value={mealForm.amount} onChange={value=>setMealForm({...mealForm,amount:value})} required />
              <input className="field__input" type="date" value={mealForm.effective_from} onChange={(event) => setMealForm({ ...mealForm, effective_from: event.target.value })} />
              <input className="field__input" placeholder="Motivo" value={mealForm.reason} onChange={(event) => setMealForm({ ...mealForm, reason: event.target.value })} />
              <button className="button button_primary" type="submit">Atualizar vale</button>
            </form>
          )}
          {mealHistory.map((item) => <div className="employees-page__row" key={item.id}><div><strong>{formatMoney(item.new_amount)}</strong><span>Vigência: {formatDate(item.effective_from)} · Anterior: {formatMoney(item.previous_amount)}</span></div></div>)}
        </div>
      )}

      {activeTab === 'Vales' && (
        <div className="panel employees-page__stack">
          {advanceProfile?.current_cycle ? (
            <div className="employees-page__summary">
              <div><span>Ciclo atual</span><strong>{advanceProfile.open_cycle ? `Aberto em ${formatDate(advanceProfile.open_cycle.opened_at)}` : '-'}</strong></div>
              <div><span>Acumulado no ciclo</span><strong>{formatMoney(advanceProfile.current_cycle.accumulated)}</strong></div>
              <div><span>Limite aplicável</span><strong>{formatMoney(advanceProfile.current_cycle.maximum_limit)} ({advanceProfile.current_cycle.maximum_percentage}%)</strong></div>
              <div><span>Restante disponível</span><strong>{formatMoney(advanceProfile.current_cycle.remaining)}</strong></div>
            </div>
          ) : (
            <p>Nenhum ciclo de vales aberto.</p>
          )}

          {advanceProfile?.history?.map((item) => (
            <div className="employees-page__row" key={item.item_id}>
              <div>
                <strong>{formatMoney(item.amount)}</strong>
                <span>{formatDate(item.list_date)} · {item.list_status === 'approved' ? 'Aprovada' : item.list_status === 'pending_approval' ? 'Aguardando aprovação' : 'Em edição'}{item.override_used ? ' · Limite ultrapassado por autorização' : ''}</span>
              </div>
            </div>
          ))}
          {advanceProfile && !advanceProfile.history?.length && <p>Nenhum vale lançado para este funcionário.</p>}
        </div>
      )}

      {activeTab === 'Auditoria' && (
        <div className="panel employees-page__stack">
          {audit.map((item) => (
            <div className="employees-page__row" key={item.id}>
              <div><strong>{item.action}</strong><span>{formatDate(item.created_at)} · {item.user_name || 'Sistema'}</span></div>
            </div>
          ))}
          {!audit.length && <p>Nenhum registro de auditoria encontrado.</p>}
        </div>
      )}

    </section>
  );
}
