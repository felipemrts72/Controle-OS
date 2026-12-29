import {SparePartsModal} from '../../components/SparePartsModal.jsx';
import {ReferencePicker} from '../../components/ProductReferences.jsx';
import {includeSpareParts} from '../../../shared/spareParts.js';
import {ItemOrderButtons} from '../../components/ItemOrderButtons.jsx';
import {moveItem} from '../../../shared/itemOrder.js';
import { paymentSchedule } from '../../../shared/paymentSchedule.js';
import {PaymentTimingFields} from '../../components/PaymentTimingFields.jsx';
import {changePaymentType} from '../../../shared/commercialPayments.js';
import { CommercialUnitDialog } from '../../components/CommercialUnitDialog.jsx';
import { MeasurementUnitSelect,loadMeasurementUnits } from '../../components/MeasurementUnitSelect/MeasurementUnitSelect.jsx';
import { MoneyInput } from '../../components/MoneyInput.jsx';
import { PdvCustomerEditor } from '../../components/PdvCustomerEditor.jsx';
import '../../components/DirectSaleModal.css';
import {DeliveryFields} from '../CommercialSalesPage/DeliveryFields.jsx';
import { InternalDeliveryDate } from './InternalDeliveryDate.jsx';
import { QuoteManufacturingPlanner } from './QuoteManufacturingPlanner.jsx';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, PackagePlus, Plus, Save, Trash2 } from 'lucide-react';
import { useToast } from '../../components/ToastProvider/ToastProvider.jsx';
import { api, getStoredUser } from '../../services/api.js';
import { canAccessPermission } from '../../utils/permissions.js';
import {
  calculatePreview, decimalToUnits, formatMoney, normalizeMoneyInput, paymentDifference,
  PAYMENT_TYPES, quoteCommercialLabel, todayInput,
} from './quoteUi.js';
import './CommercialQuotes.css';
import { normalizeCommercialQuantity,commercialQuantityScale } from '../../../shared/commercialQuantity.js';

const emptyPayment = () => ({ method_type: 'pix', description: 'PIX', calculation_type: 'amount', amount: '', percentage: '', installment_count: 1, first_due_date: '', notes: '' });
const manualItem = () => ({ _row_key:crypto.randomUUID(),item_type: 'manual', product_id: null, commercial_product_id: null, code: '', name: '', unit: 'UN', description: '', quantity: 1, unit_price: '', discount_amount: 0, save_product: true });

function editableNumber(value) {
  if (value == null || value === '') return '';
  return String(value).replace(/(\.\d*?[1-9])0+$/, '$1').replace(/\.0+$/, '');
}

function sopState(item) {
  if ((!item.product_id && !item.commercial_product_id) || item.sop_minimum_price == null) return null;
  const effective = Math.max(0, (Number(String(item.unit_price).replace(',', '.')) || 0) - (Number(String(item.discount_amount).replace(',', '.')) || 0));
  return { effective, outside: effective + 0.001 < Number(item.sop_minimum_price) };
}

function unitDiscountForEditing(item) {
  if (item.unit_discount_amount != null) return editableNumber(item.unit_discount_amount);
  const quantity = Number(item.quantity) || 0;
  return quantity > 0 ? editableNumber((Number(item.discount_amount || 0) / quantity).toFixed(2)) : '0';
}

export function QuoteFormPage({ mode }) {
  useEffect(()=>{loadMeasurementUnits().catch(()=>{});},[]);
  const { id } = useParams();
  const navigate = useNavigate();
  const toast = useToast();
  const canCreateCustomer = canAccessPermission(getStoredUser(), 'commercial.customers.create');
  const editing = mode === 'edit';
  const formRef = useRef(null);
  const productInputRef = useRef(null);
  const customerAutocompleteRef = useRef(null);
  const productAutocompleteRef = useRef(null);
  const [form, setForm] = useState({ customer_id: '', promised_date:'', quote_date: todayInput(), valid_until: '', discount_amount: 0, freight_amount: 0, notes: '', internal_notes: '' });
  const [customer, setCustomer] = useState(null);
  const [customerQuery, setCustomerQuery] = useState('');
  const [customerResults, setCustomerResults] = useState([]);
  const [customerActive, setCustomerActive] = useState(-1);
  const [customerEditor, setCustomerEditor] = useState(false);
  const [productQuery, setProductQuery] = useState('');
  const [partsOpen,setPartsOpen]=useState(false),[reference,setReference]=useState({id:'',name:''});
  const [productResults, setProductResults] = useState([]);
  const [productActive, setProductActive] = useState(-1);
  const [items, setItems] = useState([]);
  const [unitRepair,setUnitRepair]=useState(null);
  const canEditCatalog=canAccessPermission(getStoredUser(),'commercial.catalog.edit');
  const [payments, setPayments] = useState([emptyPayment()]);
  const [paymentError,setPaymentError]=useState('');
  const [loading, setLoading] = useState(editing);
  const [saving, setSaving] = useState(false);
  const [planningOpen,setPlanningOpen]=useState(false);
  const [manufacturingEnabled,setManufacturingEnabled]=useState(false);
  const savingRef=useRef(false);

  useEffect(() => {
    if (!editing) return;
    (async () => {
      try {
        const quote = (await api.get(`/commercial/quotes/${id}`)).data;
        if (!['draft', 'sent'].includes(quote.status)) {
          toast.error('Somente orçamentos abertos podem ser editados.');
          navigate(`/comercial/orcamentos/${id}`, { replace: true });
          return;
        }
        setForm({ delivery:quote.delivery || undefined, promised_date:quote.promised_date?.slice(0,10) || '', expected_updated_at:quote.updated_at, customer_id: quote.customer_id || '', quote_date: String(quote.quote_date).slice(0, 10), valid_until: quote.valid_until ? String(quote.valid_until).slice(0, 10) : '', discount_amount: editableNumber(quote.discount_amount), freight_amount: editableNumber(quote.freight_amount), notes: quote.notes || '', internal_notes: quote.internal_notes || '' });
        setCustomer(quote.customer_id ? { id: quote.customer_id, name: quote.customer_name_snapshot, ...quote.customer_snapshot,trade_name: quote.customer_snapshot?.trade_name } : null);
        setCustomerQuery(quote.customer_name_snapshot === 'Cliente não identificado' ? '' : quote.customer_name_snapshot || '');
        setManufacturingEnabled(quote.manufacturing_enabled);
        setItems(quote.items.map((item) => ({ id:item.id, manufacturing_plan:item.manufacturing_plan ? {...item.manufacturing_plan,save_tree:false}:null, item_type: item.item_type, product_id: item.product_id, commercial_product_id: item.commercial_product_id, code: item.commercial_product_code_snapshot || item.product_code_snapshot || '', name: item.commercial_product_name_snapshot || item.product_name_snapshot, unit: item.commercial_product_id?(item.current_commercial_unit||''):(item.measurement_unit_snapshot||''), unit_is_valid:item.commercial_product_id?item.current_commercial_unit_valid:undefined, unit_weight_kg:item.unit_weight_kg_snapshot, description: item.commercial_description_snapshot || item.description_snapshot || '', quantity: editableNumber(item.quantity), original_quantity:Number(item.quantity), original_unit:item.measurement_unit_snapshot, unit_price: editableNumber(item.unit_price), discount_amount: unitDiscountForEditing(item), reference_price: item.reference_price_snapshot, sop_discount_type: item.sop_discount_type_snapshot, sop_discount_value: item.sop_discount_value_snapshot, sop_minimum_price: item.sop_minimum_price_snapshot, catalog_configured: Boolean(item.product_catalog_id), save_product: item.save_product_requested !== false })));
        setPayments(quote.payment_methods.length ? quote.payment_methods.map((method) => ({ method_type: method.is_dynamic_pix?'pix_dynamic':method.method_type, payment_date:method.payment_date?.slice(0,10)||'', is_dynamic_pix:method.is_dynamic_pix, description: method.description, calculation_type: method.method_type==='credit_card'?'amount':method.calculation_type, percentage: editableNumber(method.percentage), amount: editableNumber(method.amount), installment_count: editableNumber(method.installment_count||method.installments?.length||1), first_due_date: method.first_due_date ? String(method.first_due_date).slice(0, 10) : '', notes: method.notes || '',installments:method.installments||[] })) : [emptyPayment()]);
      } catch (requestError) { toast.error(requestError.response?.data?.message || 'Não foi possível carregar o orçamento.'); }
      finally { setLoading(false); }
    })();
  }, [editing, id, navigate, toast]);

  useEffect(() => {
    if (customer || !customerQuery.trim()) { setCustomerResults([]); setCustomerActive(-1); return undefined; }
    const timer = window.setTimeout(async () => {
      try { setCustomerResults((await api.get('/commercial/quotes/customers', { params: { q: customerQuery } })).data); setCustomerActive(-1); }
      catch { setCustomerResults([]); }
    }, 180);
    return () => window.clearTimeout(timer);
  }, [customer, customerQuery]);

  useEffect(() => {
    if (!productQuery.trim()&&!reference.id) { setProductResults([]); setProductActive(-1); return undefined; }
    const request=new AbortController();
    const timer=window.setTimeout(async()=>{
      try {const response=await api.get('/commercial/quotes/products',{params:{q:productQuery,reference:reference.id||undefined},signal:request.signal});if(!request.signal.aborted){setProductResults(response.data);setProductActive(-1)}}
      catch {if(!request.signal.aborted){setProductResults([]);toast.error('Não foi possível pesquisar os produtos comerciais. Tente novamente.')}}
    },180);
    return()=>{window.clearTimeout(timer);request.abort()};
  }, [productQuery,reference.id]);

  useEffect(() => {
    function closeAutocompletes(event) {
      if (!customerAutocompleteRef.current?.contains(event.target)) { setCustomerResults([]); setCustomerActive(-1); }
      if (!productAutocompleteRef.current?.contains(event.target)) { setProductResults([]); setProductActive(-1); }
    }
    document.addEventListener('pointerdown', closeAutocompletes);
    return () => document.removeEventListener('pointerdown', closeAutocompletes);
  }, []);

  const preview = useMemo(() => calculatePreview(items, form.discount_amount, form.freight_amount), [items, form.discount_amount, form.freight_amount]);
  useEffect(()=>{
    if(payments.length!==1||payments[0]?.calculation_type!=='amount')return;
    const total=preview.totalCents;
    const amount=`${total/100n}.${(total%100n).toString().padStart(2,'0')}`;
    setPayments(current=>current.length===1&&current[0].calculation_type==='amount'&&Number(current[0].amount)!==Number(amount)?[{...current[0],amount,installments:[]}]:current);
  },[preview.totalCents,payments.length,payments[0]?.calculation_type]);
  const weightSummary=useMemo(()=>items.reduce((result,item)=>{const quantity=Number(String(item.quantity||0).replace(',','.'));if(item.unit==='KG')result.known+=quantity;else if(item.unit_weight_kg==null||item.unit_weight_kg==='')result.missing++;else result.known+=quantity*Number(String(item.unit_weight_kg).replace(',','.'));return result},{known:0,missing:0}),[items]);
  const activePayments = payments.filter((payment) => payment.amount || payment.percentage);
  const paymentRemaining = paymentDifference(activePayments, preview.totalCents);
  let scheduleError=null;for(const [index,payment] of payments.entries()){if(!payment.amount&&!payment.percentage)continue;try{paymentSchedule(payment,Math.round(payment.calculation_type==='percentage'?Number(preview.totalCents)*Number(String(payment.percentage).replace(',','.'))/100:Number(payment.amount)*100),index)}catch(error){scheduleError=error;break}}
  function focusPayment(field){setPaymentError(field||'');const match=field?.match(/^payment_methods\.(\d+)(?:\.(.*))?/);if(!match)return;setTimeout(()=>{const condition=formRef.current?.querySelector('[data-payment-index="'+match[1]+'"]');condition?.scrollIntoView({block:'center',behavior:'smooth'});const input=condition?.querySelector('[data-payment-field="'+match[2]+'"]')||condition?.querySelector('input,select');input?.focus();input?.setAttribute('aria-invalid','true')},0)}
  const paymentMessage = scheduleError? scheduleError.message : paymentRemaining === null ? 'Revise os valores das condições de pagamento.'
    : paymentRemaining > 0n ? `Faltam ${formatMoney(Number(paymentRemaining) / 100)} nas condições de pagamento.`
      : paymentRemaining < 0n ? `As condições excedem o total em ${formatMoney(Number(-paymentRemaining) / 100)}.` : '';
  const focusItem = (index, field) => window.setTimeout(() => formRef.current?.querySelector(`[data-item-index="${index}"][data-field="${field}"]`)?.focus(), 0);

  function selectCustomer(item) {
    setCustomer(item); setCustomerQuery(item.name); setForm((current) => ({ ...current, customer_id: item.id }));
    setCustomerResults([]); setCustomerActive(-1); window.setTimeout(() => productInputRef.current?.focus(), 0);
  }
  function changeCustomerQuery(value) {
    setCustomerQuery(value); if (customer) setCustomer(null); setForm((current) => ({ ...current, customer_id: '' }));
  }
  function customerKeyDown(event) {
    if (event.key === 'ArrowDown') { event.preventDefault(); setCustomerActive((current) => Math.min(customerResults.length - 1, current + 1)); return; }
    if (event.key === 'ArrowUp') { event.preventDefault(); setCustomerActive((current) => Math.max(0, current - 1)); return; }
    if (event.key === 'Escape') { event.preventDefault(); setCustomerResults([]); setCustomerActive(-1); return; }
    if (event.key === 'Enter') { event.preventDefault(); if (customerActive >= 0 && customerResults[customerActive]) selectCustomer(customerResults[customerActive]); else { setCustomerResults([]); setCustomerActive(-1); productInputRef.current?.focus(); } }
  }

  function addProduct(product) {
    if(!product.unit||product.unit_is_valid===false){if(canEditCatalog)setUnitRepair(product);else toast.error('Unidade comercial inválida. Solicite a correção a um usuário com permissão de edição do Catálogo.');return;}
    const index = items.length;
    setItems((current) => [...current, { _row_key:crypto.randomUUID(),item_type: 'product', product_id: product.product_id, commercial_product_id: product.commercial_product_id, code: product.code || '', name: product.name, unit: product.unit || 'UN', unit_weight_kg:product.unit_weight_kg, description: product.description || product.name, quantity: 1, unit_price: product.reference_price || '', discount_amount: 0, reference_price: product.reference_price, sop_discount_type: product.sop_discount_type, sop_discount_value: product.sop_discount_value, sop_minimum_price: product.sop_minimum_price, catalog_configured: product.catalog_configured, catalog_version_number: product.catalog_version_number, origin_type: product.origin_type }]);
    setProductResults([]); setProductActive(-1); setProductQuery(''); focusItem(index, 'quantity');
  }
  function productKeyDown(event) {
    if (event.key === 'ArrowDown') { event.preventDefault(); setProductActive((current) => Math.min(productResults.length - 1, current + 1)); return; }
    if (event.key === 'ArrowUp') { event.preventDefault(); setProductActive((current) => Math.max(0, current - 1)); return; }
    if (event.key === 'Escape') { event.preventDefault(); setProductResults([]); setProductActive(-1); return; }
    if (event.key === 'Enter') { event.preventDefault(); if (productActive >= 0 && productResults[productActive]) addProduct(productResults[productActive]); }
  }
  function addManual() { const index = items.length; setItems((current) => [...current, manualItem()]); focusItem(index, 'name'); }
  function updateItem(index, field, value) { setItems((current) => current.map((item, itemIndex) => itemIndex === index ? { ...item, [field]: value } : item)); }
  function updatePayment(index, field, value) {
    setPaymentError('');
    setPayments((current) => current.map((payment, paymentIndex) => {
      if (paymentIndex !== index) return payment;
      const next = field==='method_type'?changePaymentType(payment,value):{ ...payment, [field]: value };
      if(field==='method_type'&&value==='credit_card'&&payment.calculation_type==='percentage')next.amount=(Number(preview.totalCents)/100*Number(payment.percentage||0)/100).toFixed(2);
      if (field === 'method_type') next.description = PAYMENT_TYPES.find(([type]) => type === value)?.[1] || 'Outra condição';
      if (['amount','percentage','calculation_type'].includes(field)) next.installments=[];
      if (field === 'calculation_type') { next.amount = value === 'amount' ? next.amount : ''; next.percentage = value === 'percentage' ? next.percentage : ''; }
      return next;
    }));
  }
  function keyboardNavigate(event) {
    if (event.defaultPrevented || event.nativeEvent.isComposing || event.key !== 'Enter' || event.target.tagName === 'TEXTAREA' || event.target.type === 'checkbox' || event.target.closest('[role="listbox"]')) return;
    if (!event.target.matches('[data-keyboard-field]')) return;
    event.preventDefault();
    const fields = [...formRef.current.querySelectorAll('[data-keyboard-field]:not([disabled])')].filter((field) => field.offsetParent !== null);
    const current = fields.indexOf(event.target);
    fields[current + (event.shiftKey ? -1 : 1)]?.focus();
  }

  async function submit(event) {
    event.preventDefault();
    if (savingRef.current) return;
    if (!items.length) return toast.error('Adicione pelo menos um item.');
    const invalid=items.find(i=>i.commercial_product_id&&(!i.unit||i.unit_is_valid===false));if(invalid){if(canEditCatalog)setUnitRepair(invalid);else toast.error('Regularize a unidade comercial no Catálogo.');return;}
    for(const [index,item] of items.entries())if(!item.id||Number(String(item.quantity).replace(',','.'))!==item.original_quantity||item.unit!==item.original_unit)try{normalizeCommercialQuantity(item.quantity,item.unit)}catch(error){return toast.error(`Item ${index+1}: ${error.message}`)}
    const monetaryValues = [form.discount_amount, form.freight_amount, ...items.flatMap((item) => [item.unit_price, item.discount_amount]), ...activePayments.filter((payment) => payment.calculation_type === 'amount').map((payment) => payment.amount)];
    if (monetaryValues.some((value) => decimalToUnits(value, 2) === null)) return toast.error('Revise os valores monetários. Use no máximo duas casas decimais.');
    if(scheduleError){focusPayment(scheduleError.field);return toast.error(scheduleError.message)}
    if (activePayments.length && paymentRemaining !== 0n) return toast.error(paymentMessage);
    const payload = { ...form,delivery:{mode:form.delivery?.mode||'a_definir',...form.delivery,...(['transportadora','frota_propria'].includes(form.delivery?.mode)&&form.delivery?.estimated_weight_kg==null?{estimated_weight_kg:weightSummary.known,weight_missing_items:weightSummary.missing}:{})}, customer_id: customer?.id || null, customer_name: customer ? customer.name : customerQuery,
      items: items.map((item) => item.commercial_product_id
        ? { commercial_product_id: item.commercial_product_id, unit: item.unit, description: item.description, quantity: item.quantity, unit_price: item.unit_price, discount_amount: item.discount_amount }
        : item.product_id
          ? { product_id: item.product_id, description: item.description, quantity: item.quantity, unit_price: item.unit_price, discount_amount: item.discount_amount }
          : { name: item.name, code: item.code, unit: item.unit, unit_weight_kg:item.unit_weight_kg??null, description: item.description, quantity: item.quantity, unit_price: item.unit_price, discount_amount: item.discount_amount, save_product: item.save_product }),
      payment_methods: activePayments.map((payment) => ({ ...payment, amount: payment.calculation_type === 'amount' ? payment.amount : undefined, percentage: payment.calculation_type === 'percentage' ? payment.percentage : undefined })) };
    for(const item of items) if(item.manufacturing_plan?.save_tree && item.manufacturing_plan.version>0) {
      if(!window.confirm('Substituir a composição definitiva de '+item.name+' pela estrutura por unidade deste planejamento?')) return;
      item.manufacturing_plan.confirm_replace=true;
    }
    payload.manufacturing_enabled=manufacturingEnabled;
    payload.items=payload.items.map((item,i)=>({...item,id:items[i].id,manufacturing_plan:items[i].manufacturing_plan || null}));
    try {
      savingRef.current=true; setSaving(true);
      const response = editing ? await api.put(`/commercial/quotes/${id}`, payload) : await api.post('/commercial/quotes', payload);
      if(items.some(item=>item.manufacturing_plan?.save_tree)) toast.success('Árvore cadastrada ou atualizada no estoque.');
      toast.success(editing ? 'Orçamento atualizado.' : `${quoteCommercialLabel(response.data)} criado.`); navigate(`/comercial/orcamentos/${response.data.id}`);
    } catch (requestError) { focusPayment(requestError.response?.data?.field);if(canEditCatalog&&['COMMERCIAL_UNIT_REQUIRED','COMMERCIAL_UNIT_INVALID'].includes(requestError.response?.data?.code)){const item=items.find(i=>i.commercial_product_id===requestError.response.data.details?.commercial_product_id);if(item)setUnitRepair(item);}toast.error(requestError.response?.data?.message || 'Não foi possível salvar o orçamento.'); }
    finally { savingRef.current=false;setSaving(false); }
  }

  async function openPlanning() {
    try {
      const next=await Promise.all(items.map(async item=>item.manufacturing_plan?item:{...item,manufacturing_plan:(await api.post('/commercial/quotes/manufacturing/template',{product_id:item.product_id,commercial_product_id:item.commercial_product_id,name:item.name,unit:item.unit})).data}));
      if (!items.some(item=>item.manufacturing_plan)) setManufacturingEnabled(true);
      setItems(next);setPlanningOpen(true);
    } catch(e) {toast.error(e.response?.data?.message || 'Não foi possível carregar o planejamento.');}
  }
  if(planningOpen) return <QuoteManufacturingPlanner items={items} setItems={setItems} promisedDate={form.promised_date} setPromisedDate={value=>setForm(current=>({...current,promised_date:value}))} enabled={manufacturingEnabled} setEnabled={setManufacturingEnabled} onClose={()=>setPlanningOpen(false)} onSave={()=>submit({preventDefault(){}})} saving={saving} />;
  if (loading) return <section className="page"><div className="panel">Carregando orçamento...</div></section>;
  return (
    <>
    <form ref={formRef} className="page commercial-quote-form" onSubmit={submit} onKeyDown={keyboardNavigate}>
      <header className="page__header commercial-quote-form__page-header"><div><h1 className="page__title">{editing ? 'Editar orçamento' : 'Novo orçamento'}</h1><p className="commercial-quotes__subtitle">Preencha e avance com Enter. Shift + Enter retorna.</p></div><Link className="button" to={editing ? `/comercial/orcamentos/${id}` : '/comercial/orcamentos'}><ArrowLeft size={18} /> Voltar</Link></header>

      <section className="panel commercial-quote-form__section"><div className="commercial-quote-form__heading"><span>1</span><h2>Cliente <small>opcional</small></h2></div><div className="commercial-quote-form__lookup commercial-quote-form__lookup_customer"><div className="commercial-quote-form__autocomplete" ref={customerAutocompleteRef}><input aria-autocomplete="list" aria-controls="quote-customer-results" aria-expanded={customerResults.length > 0} aria-activedescendant={customerActive >= 0 ? `quote-customer-option-${customerActive}` : undefined} className="field__input" data-keyboard-field role="combobox" value={customerQuery} onChange={(event) => changeCustomerQuery(event.target.value)} onKeyDown={customerKeyDown} placeholder="Digite um nome ou pesquise um cliente" />{customerResults.length > 0 && <div className="commercial-quote-form__results" id="quote-customer-results" role="listbox">{customerResults.map((item, index) => <button className={index === customerActive ? 'is-active' : ''} id={`quote-customer-option-${index}`} type="button" role="option" aria-selected={index === customerActive} key={item.id} onMouseDown={(event) => event.preventDefault()} onClick={() => selectCustomer(item)}><strong>{item.name}</strong><span>{[item.trade_name, item.tax_id, item.city].filter(Boolean).join(' · ')}</span></button>)}</div>}</div>{canCreateCustomer && <button aria-label="Cadastrar cliente" className="button commercial-quote-form__add-button" type="button" onClick={() => setCustomerEditor(true)} title="Cadastrar cliente"><Plus size={19} /></button>}</div><p className="commercial-quote-form__hint">{customer ? 'Cliente cadastrado selecionado; os dados atuais serão congelados no orçamento.' : customerQuery.trim() ? `Nome avulso: ${customerQuery.trim()}` : 'Sem nome: será exibido como Cliente não identificado.'}</p></section>

      <section className="panel commercial-quote-form__section"><div className="commercial-quote-form__heading"><span>2</span><h2>Itens</h2></div><ReferencePicker filter value={reference.name} onChange={(id,name)=>setReference({id,name})}/><div className="commercial-quote-form__lookup commercial-quote-form__lookup_product"><button className="button" type="button" onClick={()=>setPartsOpen(true)}>Peças de reposição</button><div className="commercial-quote-form__autocomplete" ref={productAutocompleteRef}><input ref={productInputRef} aria-autocomplete="list" aria-controls="quote-product-results" aria-expanded={productResults.length > 0} aria-activedescendant={productActive >= 0 ? `quote-product-option-${productActive}` : undefined} className="field__input" role="combobox" value={productQuery} onChange={(event) => setProductQuery(event.target.value)} onKeyDown={productKeyDown} placeholder="Digite código ou nome comercial" />{productResults.length > 0 && <div className="commercial-quote-form__results" id="quote-product-results" role="listbox">{productResults.map((product, index) => <button className={index === productActive ? 'is-active' : ''} id={`quote-product-option-${index}`} type="button" role="option" aria-selected={index === productActive} key={`${product.origin_type}-${product.id}`} onMouseDown={(event) => event.preventDefault()} onClick={() => addProduct(product)}><strong>{[product.code, product.name].filter(Boolean).join(' — ')}</strong><span>{['Catálogo Comercial', product.reference_price ? formatMoney(product.reference_price) : 'Preço a informar', product.catalog_configured ? `Catálogo${product.catalog_version_number ? ` v${product.catalog_version_number}` : ''}` : 'Sem catálogo técnico', product.sop_minimum_price != null ? `SOP mín. ${formatMoney(product.sop_minimum_price)}` : 'SOP não configurada'].filter(Boolean).join(' · ')}</span></button>)}</div>}</div><button className="button" type="button" onClick={addManual}><PackagePlus size={17} /> Item manual</button></div>
        <div className="commercial-quote-form__items">{items.length === 0 && <p className="commercial-quotes__feedback">Pesquise um Produto Comercial ou adicione um item manual.</p>}{items.map((item, index) => { const registered = Boolean(item.product_id || item.commercial_product_id); return <article className="commercial-quote-form__item" key={item.id||item._row_key||index}><div className="commercial-quote-form__item-title"><strong>{registered ? `${item.code ? `${item.code} — ` : ''}${item.name}` : `Item manual ${index + 1}`}</strong><ItemOrderButtons index={index} count={items.length} onMove={direction=>setItems(current=>moveItem(current,index,direction))}/><button aria-label={`Remover item ${index + 1}`} className="button button_danger commercial-quote-form__remove" type="button" onClick={() => setItems((current) => current.filter((_, itemIndex) => itemIndex !== index))}><Trash2 size={16} /><span>Remover</span></button></div>
          {!registered && <div className="commercial-quote-form__manual-grid"><label className="field"><span className="field__label">Nome *</span><input className="field__input" data-keyboard-field data-item-index={index} data-field="name" value={item.name} onChange={(event) => updateItem(index, 'name', event.target.value)} /></label><label className="field"><span className="field__label">Código</span><input className="field__input" data-keyboard-field value={item.code} onChange={(event) => updateItem(index, 'code', event.target.value)} /></label><MeasurementUnitSelect value={item.unit} onChange={(event) => updateItem(index, 'unit', event.target.value)} /><label className="field"><span className="field__label">Peso unitário (kg)</span><input className="field__input" data-keyboard-field type="number" min="0" step="0.001" value={item.unit_weight_kg??''} onChange={event=>updateItem(index,'unit_weight_kg',event.target.value)}/></label></div>}
          <div className="commercial-quote-form__item-grid"><label className="field commercial-quote-form__description"><span className="field__label">Descrição</span><input className="field__input" data-keyboard-field value={item.description} onChange={(event) => updateItem(index, 'description', event.target.value)} /></label><label className="field"><span className="field__label">Qtd. ({item.unit||'UN'})</span><input className="field__input" data-keyboard-field data-item-index={index} data-field="quantity" inputMode={commercialQuantityScale(item.unit)===0?'numeric':'decimal'} type="text" value={item.quantity} onChange={(event) => updateItem(index, 'quantity', event.target.value)} /></label><label className="field"><span className="field__label">Preço unit.</span><MoneyInput className="field__input" data-keyboard-field value={item.unit_price} onChange={value => updateItem(index, 'unit_price', value)} /></label><label className="field"><span className="field__label">Desconto / un.</span><MoneyInput className="field__input" data-keyboard-field value={item.discount_amount} onChange={value => updateItem(index, 'discount_amount', value)} /></label><div className="commercial-quote-form__line-total"><span>Total</span><strong>{formatMoney(preview.rows[index]?.subtotal)}</strong></div></div>
          {!registered && <label className="commercial-quote-form__save-product"><input type="checkbox" checked={item.save_product} onChange={(event) => updateItem(index, 'save_product', event.target.checked)} /> Salvar produto <span>(cria Produto Comercial; nunca cria Produto operacional)</span></label>}
          {registered && (item.catalog_configured ? item.sop_minimum_price != null ? <div className={`commercial-quote-form__sop ${sopState(item)?.outside ? 'is-outside' : 'is-inside'}`}><span>Referência <b>{formatMoney(item.reference_price)}</b></span><span>SOP máx. <b>{item.sop_discount_type === 'percentage' ? `${item.sop_discount_value}%` : formatMoney(item.sop_discount_value)}</b></span><span>Mínimo <b>{formatMoney(item.sop_minimum_price)}</b></span><span>Efetivo <b>{formatMoney(sopState(item)?.effective)}</b></span><strong>{sopState(item)?.outside ? 'Fora da SOP' : 'Dentro da SOP'}</strong></div> : <p className="commercial-quote-form__catalog-note">SOP não configurada.</p> : <p className="commercial-quote-form__catalog-note">Produto sem Catálogo Técnico; informe o preço.</p>)}</article>; })}</div>
      </section>

      <section className="panel commercial-quote-form__section"><div className="commercial-quote-form__heading"><span>3</span><h2>Condições comerciais</h2></div><h3>Entrega e retirada</h3><p>Peso calculado: {weightSummary.known.toLocaleString('pt-BR',{minimumFractionDigits:2,maximumFractionDigits:2})} kg{weightSummary.missing>0&&` · cálculo incompleto: ${weightSummary.missing} item(ns) sem peso`}</p><DeliveryFields value={form.delivery} customer={customer} onChange={delivery=>setForm(current=>({...current,delivery}))}/><InternalDeliveryDate pickup={form.delivery?.mode==='retirada'} value={form.promised_date} onChange={value=>setForm(current=>({...current,promised_date:value}))} /><div className="commercial-quote-form__conditions"><label className="field"><span className="field__label">Data *</span><input className="field__input" data-keyboard-field type="date" value={form.quote_date} onChange={(event) => setForm((current) => ({ ...current, quote_date: event.target.value }))} /></label><label className="field"><span className="field__label">Validade</span><input className="field__input" data-keyboard-field type="date" value={form.valid_until} onChange={(event) => setForm((current) => ({ ...current, valid_until: event.target.value }))} /></label><label className="field"><span className="field__label">Desconto geral</span><MoneyInput className="field__input" data-keyboard-field value={form.discount_amount} onChange={value=>setForm(current=>({...current,discount_amount:value}))}/></label><label className="field"><span className="field__label">Frete</span><MoneyInput className="field__input" data-keyboard-field value={form.freight_amount} onChange={value=>setForm(current=>({...current,freight_amount:value}))}/></label></div></section>

      <section className="panel commercial-quote-form__section"><div className="commercial-quote-form__heading"><span>4</span><h2>Pagamento</h2></div><div className="commercial-quote-form__payments">{payments.map((payment, index) => <article className="commercial-quote-form__payment" data-payment-index={index} key={index}><header className="commercial-quote-form__payment-header"><strong>Condição {index + 1}</strong></header><div className="commercial-quote-form__payment-grid"><label className="field"><span className="field__label">Forma</span><select className="field__input" data-keyboard-field aria-label="Forma" value={payment.method_type} onChange={(event) => updatePayment(index, 'method_type', event.target.value)}>{PAYMENT_TYPES.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label><label className="field"><span className="field__label">Descrição</span><input className="field__input" data-keyboard-field value={payment.description} onChange={(event) => updatePayment(index, 'description', event.target.value)} /></label>{payment.method_type!=='credit_card'&&<label className="field"><span className="field__label">Definir por</span><select className="field__input" data-keyboard-field value={payment.calculation_type} onChange={(event) => updatePayment(index, 'calculation_type', event.target.value)}><option value="amount">Valor</option><option value="percentage">Percentual</option></select></label>}<label className="field"><span className="field__label">{payment.method_type==='credit_card'?'Valor total':'Valor / %'}</span>{payment.calculation_type==='amount'?<MoneyInput className="field__input" data-keyboard-field value={payment.amount} onChange={value=>updatePayment(index,'amount',value)}/>:<input className="field__input" data-keyboard-field inputMode="decimal" value={payment.percentage} onChange={event=>updatePayment(index,'percentage',event.target.value)}/>} </label><PaymentTimingFields conditionIndex={index} errorField={paymentError} payment={payment} total={preview.total} onChange={values=>{setPaymentError('');setPayments(current=>current.map((p,i)=>i===index?{...p,...values}:p))}}/></div><button aria-label={`Remover condição ${index + 1}`} className="button button_danger commercial-quote-form__payment-remove" type="button" onClick={() => setPayments((current) => current.filter((_, paymentIndex) => paymentIndex !== index))}><Trash2 size={16} /><span>Remover condição</span></button></article>)}</div>{activePayments.length > 0 && <p className={`commercial-quote-form__payment-balance ${paymentMessage ? 'is-unbalanced' : 'is-balanced'}`}>{paymentMessage || 'Condições de pagamento fecham exatamente o total.'}</p>}<button className="button commercial-quote-form__add-payment" type="button" onClick={() => setPayments((current) => [...current, emptyPayment()])}><Plus size={17} /> Adicionar condição</button></section>

      <section className="panel commercial-quote-form__section"><div className="commercial-quote-form__heading"><span>5</span><h2>Observações</h2></div><div className="commercial-quote-form__notes"><label className="field"><span className="field__label">Observações comerciais</span><textarea className="field__input commercial-quote-form__textarea" rows="2" value={form.notes} onChange={(event) => setForm((current) => ({ ...current, notes: event.target.value }))} /></label><label className="field"><span className="field__label">Observações internas <small>nunca aparecem no PDF</small></span><textarea className="field__input commercial-quote-form__textarea" rows="2" value={form.internal_notes} onChange={(event) => setForm((current) => ({ ...current, internal_notes: event.target.value }))} /></label></div></section>

      <section className="panel commercial-quote-form__summary"><div><span>Bruto</span><strong>{formatMoney(preview.gross)}</strong></div><div><span>Descontos dos itens</span><strong>- {formatMoney(preview.itemDiscount)}</strong></div><div><span>Subtotal</span><strong>{formatMoney(preview.subtotal)}</strong></div><div><span>Desconto geral</span><strong>- {formatMoney(preview.generalDiscount)}</strong></div><div><span>Frete</span><strong>{formatMoney(preview.freight)}</strong></div><div className="commercial-quote-form__summary-total"><span>Total</span><strong>{formatMoney(preview.total)}</strong></div></section>
      <footer className="commercial-quote-form__footer"><button className="button" type="button" disabled={saving || !items.length} onClick={openPlanning}>Lançar processo de fabricação</button><Link className="button" to={editing ? `/comercial/orcamentos/${id}` : '/comercial/orcamentos'}>Cancelar</Link><button className="button button_primary" type="submit" disabled={saving}><Save size={18} /> {saving ? 'Salvando...' : 'Salvar orçamento'}</button></footer>
    </form>
    {partsOpen&&<SparePartsModal endpoint="/commercial/quotes/products" existingItems={items} onClose={()=>setPartsOpen(false)} onAdd={(products,mode)=>setItems(includeSpareParts(items,products,mode))}/>} {unitRepair&&<CommercialUnitDialog product={unitRepair} onClose={()=>setUnitRepair(null)} onSaved={product=>{setUnitRepair(null);if(items.some(i=>i.commercial_product_id===product.commercial_product_id))setItems(current=>current.map(i=>i.commercial_product_id===product.commercial_product_id?{...i,unit:product.unit,unit_is_valid:true}:i));else addProduct(product)}}/>}{customerEditor&&<PdvCustomerEditor apiBase="/commercial" cepPath="/commercial/customers/cep" searchPath="/commercial/quotes/customers" onSaved={item=>{selectCustomer(item);setCustomerEditor(false)}} onClose={()=>setCustomerEditor(false)}/>}
    </>
  );
}
