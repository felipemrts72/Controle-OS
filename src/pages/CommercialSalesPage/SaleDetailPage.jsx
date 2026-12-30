import {SaleDelivery} from './DeliveryFields.jsx';
import {SaleRevisionDialog,titles} from './SaleRevisionDialog.jsx';
import { useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { ArrowLeft, FileText, ClipboardList } from 'lucide-react';
import { QuoteManufacturingIssue } from '../CommercialQuotesPage/QuoteManufacturingIssue.jsx';
import { allowed, date, money, PeriodProgress, useSaleData } from './SalesPage.jsx';
import { Finance, Documents, History, SaleReceiptActions } from './SaleActions.jsx';
const tabs = [
  ['overview', 'Visão geral'],
  ['finance', 'Financeiro', 'finance'],
  ['production', 'Produção', 'orders.view'],
  ['purchases', 'Compras', 'orders.view'],
  ['shipping', 'Expedição', 'shipping.view'],
  ['documents', 'Documentos'],
  ['history', 'Histórico'],
];
const number = (v) => Number(v).toLocaleString('pt-BR', { maximumFractionDigits: 6 });
const taskState = (t) =>
  t.status === 'ready'
    ? 'Concluído'
    : Number(t.completed_quantity) > 0
      ? 'Em andamento'
      : t.is_released
        ? 'Liberado'
        : 'Aguardando componentes';
const labelStates = {
  waiting_tasks: 'Aguardando fabricação',
  released_for_label: 'Liberado para etiqueta',
  label_generated: 'Etiqueta gerada',
  ready_without_label: 'Preparado sem etiqueta',
  shipped: 'Expedido',
};
function Summary({ pairs }) {
  return (
    <div className="sh-summary">
      {pairs.filter(Boolean).map(([k, v]) => (
        <div key={k}>
          <small>{k}</small>
          <strong>{v}</strong>
        </div>
      ))}
    </div>
  );
}
function General({ h, data }) {
  const f = allowed('finance'),
    c = data.customer_snapshot || {};
  return (
    <>
      <h3>Informações comerciais</h3>
      <Summary
        pairs={[
          [
            h.customer_name_snapshot,
            [c.phone, c.whatsapp, c.email, c.city || c.location].filter(Boolean).join(' · ') ||
              'Contato não informado',
          ],
          ['Origem', h.origin==='pdv'?'Venda direta / PDV':'Orçamento #'+h.commercial_number],
        ]}
      />
      <h3>Produtos vendidos</h3>
      {data.items.map((x, i) => (
        <div className="sh-line" key={i}>
          <div>
            <strong>{x.product_name_snapshot}</strong>
            <small>
              {x.product_code_snapshot} · {number(x.quantity)} {x.measurement_unit_snapshot}
            </small>
          </div>
          {f && (
            <div>
              <strong>{money(x.subtotal)}</strong>
              <small>
                {money(x.unit_price)} / un. · desconto {money(x.unit_discount_amount)} / un.
              </small>
            </div>
          )}
        </div>
      ))}
      {f && (
        <Summary
          pairs={[
            ['Subtotal', money(data.subtotal)],
            ['Desconto geral', money(data.discount_amount)],
            ['Frete', money(data.freight_amount)],
            ['Total', money(h.total)],
          ]}
        />
      )}
      {data.customer_reference&&<p>Pedido do cliente · {data.customer_reference}</p>}{data.delivery_notes&&<p>Entrega · {data.delivery_notes}</p>}{data.notes && <p>{data.notes}</p>}
      {f && (
        <>
          <h3>Financeiro</h3>
          <Summary
            pairs={[
              [h.financial, money(h.received) + ' recebidos'],
              ['Saldo pendente', money(h.balance)],
              ['Próximo vencimento', date(h.next_due)],
              h.overdue && ['Vencimento', 'Em atraso'],
            ]}
          />
        </>
      )}
      {allowed('orders.view') && (
        <>
          <h3>Produção</h3>
          <PeriodProgress row={h} />
          <Summary
            pairs={[
              ['Ordem', h.order_number || 'Sem ordem vinculada'],
              ['Concluídas', h.done],
              ['Liberadas', h.released],
              ['Aguardando componentes', h.blocked],
            ]}
          />
        </>
      )}
      {allowed('shipping.view') && (
        <>
          <h3>Entrega</h3>
          <Summary
            pairs={[
              ['Previsão', date(h.promised_date)],
              ['Expedição', h.shipping],
              ['Volumes preparados', h.prepared],
              ['Volumes expedidos', h.shipped],
            ]}
          />
        </>
      )}
    </>
  );
}
function Tasks({ tasks }) {
  return tasks.map((t) => (
    <div className="sh-line" key={t.id}>
      <div>
        <strong>{t.task_name}</strong>
        <small>
          {t.dependencies ? 'Depende de ' + t.dependencies : ''} {t.manufacturing_notes}
        </small>
      </div>
      <div>
        {number(t.completed_quantity)} / {number(t.quantity)} {t.measurement_unit_code}
        <small>{taskState(t)}</small>
      </div>
    </div>
  ));
}
function Tree({ nodes, tasks, parent = null, depth = 0 }) {
  return (
    depth < 40 && (
      <ul className="sh-tree">
        {nodes
          .filter((n) => (n.parent_key || null) === parent)
          .map((n) => {
            const t = tasks.find((t) => t.manufacturing_node_key === n.key);
            return (
              <li key={n.key}>
                <strong>{n.name || n.new_product?.name || 'Componente'}</strong>{' '}
                <small>{t ? taskState(t) : 'Sem demanda vinculada'}</small>
                <Tree nodes={nodes} tasks={tasks} parent={n.key} depth={depth + 1} />
              </li>
            );
          })}
      </ul>
    )
  );
}
function Production({ h, data }) {
  return (
    <>
      <Summary
        pairs={[
          ['Ordem', h.order_number || 'Sem ordem vinculada'],
          ['Criação da ordem', date(data.order?.created_at)],
          ['Situação', h.production],
          ['Previsão', date(h.promised_date)],
        ]}
      />
      <h3>Tarefas por setor</h3>
      {[...new Set(data.tasks.map((t) => t.sector))].map((sector) => (
        <section key={sector}>
          <h4>{sector}</h4>
          <Tasks tasks={data.tasks.filter((t) => t.sector === sector)} />
        </section>
      ))}
      {!data.tasks.length && <p className="sh-empty">Nenhuma tarefa de fabricação vinculada.</p>}
      <h3>Planejamento salvo</h3>
      {data.plans
        .filter((p) => p.plan?.nodes?.length)
        .map((p) => (
          <details key={p.id}>
            <summary>{p.name}</summary>
            <Tree nodes={p.plan.nodes} tasks={data.tasks.filter((t) => t.item_id === p.id)} />
          </details>
        ))}
      {!data.plans.some((p) => p.plan?.nodes?.length) && (
        <p>Sem árvore de fabricação salva para esta venda.</p>
      )}
    </>
  );
}
function Shipping({ data }) {
  return (
    <>
      <Summary
        pairs={[
          ['Ordem', data.order?.sale_number || 'Sem ordem vinculada'],
          ['Transportadora', data.order?.carrier_name || '—'],
          [
            'Destino',
            [data.order?.destination_city, data.order?.destination_uf].filter(Boolean).join(' / ') || '—',
          ],
          ['Nota fiscal', data.order?.invoice_number || '—'],
        ]}
      />
      {data.volumes.map((v) => (
        <div className="sh-line" key={v.id}>
          <div>
            <strong>{v.product_name_snapshot}</strong>
            <small>
              Volume {v.volume_number}/{v.total_volumes} · {v.description}
            </small>
          </div>
          <div>
            {labelStates[v.label_status] || v.label_status}
            <small>
              {v.shipment_code || ''} {v.shipped_at ? date(v.shipped_at) : ''}
            </small>
          </div>
        </div>
      ))}
      {!data.volumes.length && <p className="sh-empty">Nenhum volume registrado na expedição.</p>}
      <Link
        className="button"
        to={data.order ? '/expedicao?venda=' + encodeURIComponent(data.order.sale_number) : '/expedicao'}
      >
        Abrir expedição
      </Link>
    </>
  );
}
export function SaleDetailPage() {
  const { id } = useParams();
  const [params, setParams] = useSearchParams();
  const choices = tabs.filter(([, , p]) => !p || allowed(p));
  const active = choices.find(([key]) => key === params.get('aba')) || choices[0];
  const [tab, title] = active;
  const [v, setV] = useState(0),
    [issue, setIssue] = useState(false),
    [opened, setOpen] = useState(false),
    [page, setPage] = useState(1);
  const path = '/commercial/sales/' + id,
    header = useSaleData(path + '/header', v),
    part = useSaleData(path + '/' + tab + (tab === 'history' ? '?page=' + page : ''), v),
    h = header.data,
    data = part.data;
  const [deliveryOpen,showDelivery]=useState(false);
  const [edit,setEdit]=useState(null),[notice,message]=useState('');
  const start=(action,receipt)=>setEdit({action,receipt});
  const refresh = () => setV((n) => n + 1);
  function go(key) {
    setOpen(false);
    setParams({ aba: key });
  }
  return (
    <section className="page sh">
      <Link className="sh-back" to="/comercial/vendas">
        <ArrowLeft size={16} /> Vendas
      </Link>
      {header.error ? (
        <p role="alert">{header.error}</p>
      ) : !h ? (
        <p className="sh-loading">Carregando venda…</p>
      ) : (
        <>
          <header className="sh-title">
            <div>
              <small>
                Venda #{h.sale_number} · {h.status === 'confirmed' ? 'Confirmada' : h.status==='reverted'?'Conversão revertida':'Cancelada'}
              </small>
              <h1>{h.customer_name_snapshot}</h1>{h.origin!=='pdv'&&h.revised&&<small>Nova conversão de orçamento revisado</small>}
            </div>
            <div className="sh-actions">
              {h.origin!=='pdv'&&allowed('commercial.quotes.view') && (
                <Link className="button" to={'/comercial/orcamentos/' + h.commercial_quote_id}>
                  <FileText size={16} />
                  Orçamento #{h.commercial_number}
                </Link>
              )}
              <SaleReceiptActions path={path} saleNumber={h.sale_number} quick/>
              {h.status==='confirmed'&&<details className="sh-action-menu"><summary className="button button_primary">Ações</summary><div>
              {allowed('edit')&&<button onClick={e=>{e.currentTarget.closest('details').open=false;showDelivery(true)}}>Editar entrega e retirada</button>}
              {Object.entries({info:allowed('edit'),terms:allowed('terms')&&allowed('finance'),date:allowed('edit')&&(h.order_id?allowed('orders.edit'):allowed('commercial.quotes.edit')),revert:h.origin!=='pdv'&&allowed('revert'),cancel:allowed('cancel')}).filter(([,ok])=>ok).map(([key])=><button key={key} className={['cancel','revert'].includes(key)?'sh-critical':''} onClick={e=>{e.currentTarget.closest('details').open=false;start(key)}}>{titles[key]}</button>)}
              {h.origin!=='pdv'&&allowed('commercial.quotes.view')&&allowed('commercial.quotes.edit')&&(!h.order_id||allowed('orders.edit'))&&<Link to={'/comercial/orcamentos/'+h.commercial_quote_id+'?planejamento=1'}>Revisar planejamento de fabricação</Link>}</div></details>}
              {h.order_id && (
                <Link className="button" to={'/os/' + h.order_id}>
                  <ClipboardList size={16} />
                  Ordem {h.order_number}
                </Link>
              )}
              {!h.order_id &&
                h.production === 'Aguardando geração' &&
                h.status === 'confirmed' &&
                ['orders.view', 'orders.create', 'commercial.quotes.view', 'commercial.quotes.approve'].every(
                  allowed,
                ) && <button onClick={() => setIssue(true)}>Gerar ordem de produção</button>}
            </div>
          </header>
          {deliveryOpen&&<SaleDelivery path={path} editable={allowed('edit')} onClose={()=>showDelivery(false)}/>}
          <Summary
            pairs={[
              ['Confirmação', date(h.approved_at)],
              ['Previsão de entrega', date(h.promised_date)],
              ['Responsável comercial', h.responsible || 'Não informado'],
              allowed('finance') && ['Valor confirmado', money(h.total)],
            ]}
          />
          <div className="sh-actions">
            {allowed('finance') &&
              allowed('receive') &&
              h.status === 'confirmed' &&
              tab !== 'finance' &&
              (!h.tracked || Number(h.balance) > 0) && (
                <button
                  className="button_primary"
                  onClick={() => {
                    go('finance');
                    setOpen(true);
                  }}
                >
                  Registrar recebimento
                </button>
              )}
            {h.status==='reverted'&&allowed('commercial.quotes.edit')&&<Link className="button button_primary" to={'/comercial/orcamentos/'+h.commercial_quote_id+'/editar'}>Editar orçamento</Link>}
            {notice&&<p role="status">{notice}</p>}
          </div>
          {edit&&<SaleRevisionDialog {...{h,path,...edit}} close={()=>setEdit(null)} saved={a=>{setEdit(null);message(a==='revert'?'Orçamento revertido com sucesso.':a==='receipt'?'Recebimento atualizado com sucesso.':'Alteração registrada.');refresh()}}/>}
          <nav className="sh-tabs" aria-label="Seções da venda">
            {choices.map(([k, n]) => (
              <button key={k} aria-current={tab === k ? 'page' : undefined} onClick={() => go(k)}>
                {n}
              </button>
            ))}
          </nav>
          <section className="sh-panel sh-content" key={id + tab}>
            <h2>{title}</h2>
            {part.error ? (
              <p role="alert">
                {part.error} <button onClick={refresh}>Tentar novamente</button>
              </p>
            ) : !data ? (
              <p className="sh-loading">Carregando {title.toLowerCase()}…</p>
            ) : tab === 'overview' ? (
              <General h={h} data={data} />
            ) : tab === 'finance' ? (
              <Finance {...{ h, data, path, refresh, opened, setOpen,start }} />
            ) : tab === 'production' ? (
              <Production h={h} data={data} />
            ) : tab === 'purchases' ? (
              <>
                <Tasks tasks={data} />
                {!data.length && (
                  <p className="sh-empty">Nenhuma demanda da venda direcionada ao setor de Compras.</p>
                )}
                <p>
                  As demandas exibem o andamento operacional. Não há vínculo confirmado com pedido de compra
                  ou recebimento de material.
                </p>
                {data.length > 0 && <p>Previsão da ordem: {date(h.promised_date)}</p>}
              </>
            ) : tab === 'shipping' ? (
              <>{!deliveryOpen&&<SaleDelivery path={path} editable={allowed('edit')}/>}<Shipping data={data} /></>
            ) : tab === 'documents' ? (
              <Documents {...{ h, data, path, refresh }} />
            ) : (
              <History {...{ path, data, page, setPage, refresh }} />
            )}
          </section>
          {issue && (
            <QuoteManufacturingIssue
              quoteId={h.commercial_quote_id}
              onClose={() => setIssue(false)}
              onEdit={() => location.assign('/comercial/orcamentos/' + h.commercial_quote_id)}
              onIssued={() => {
                setIssue(false);
                refresh();
              }}
            />
          )}
        </>
      )}
    </section>
  );
}
