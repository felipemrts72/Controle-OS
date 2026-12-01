import { useState } from 'react';
import { api, apiErrorMessage } from '../services/api.js';
import { Dialog, ReminderInput, CategoryEditor } from './CalendarForms.jsx';
import { weekdays } from '../../shared/calendar.js';
export function CalendarSettings({ prefs, categories, onCategory, saved, close }) {
  const [p, set] = useState(prefs),
    [err, error] = useState(''),
    [cat, edit] = useState(null),
    [busy, wait] = useState(false);
  const field = (key, type, props = {}) => (
    <input
      {...props}
      type={type}
      value={p[key]}
      onChange={(e) => set({ ...p, [key]: type === 'number' ? +e.target.value : e.target.value })}
    />
  );
  return (
    <Dialog title="Configurações do calendário e notificações" close={close}>
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          wait(true);
          try {
            saved((await api.patch('/calendar/settings', p)).data);
          } catch (x) {
            error(apiErrorMessage(x));
          } finally {
            wait(false);
          }
        }}
      >
        <div className="cal-fields">
          <label>
            Visualização padrão
            <select value={p.view} onChange={(e) => set({ ...p, view: e.target.value })}>
              {['Mensal', 'Semanal', 'Diária', 'Agenda'].map((x) => (
                <option key={x}>{x}</option>
              ))}
            </select>
          </label>
          <label>
            Início da semana
            <select value={p.firstDay} onChange={(e) => set({ ...p, firstDay: +e.target.value })}>
              {weekdays.map((x, i) => (
                <option key={x} value={i}>
                  {x}
                </option>
              ))}
            </select>
          </label>
          <label>Início do expediente{field('workStart', 'time', { required: true })}</label>
          <label>Fim do expediente{field('workEnd', 'time', { required: true })}</label>
          <label>
            Fuso horário{field('zone', 'text', { required: true, list: 'cal-zones' })}
            <datalist id="cal-zones">
              {(Intl.supportedValuesOf?.('timeZone') || ['America/Cuiaba']).map((z) => (
                <option key={z}>{z}</option>
              ))}
            </datalist>
          </label>
          <label>
            Duração padrão (min){field('duration', 'number', { min: 1, max: 1440, required: true })}
          </label>
          <label>
            Categoria padrão
            <select value={p.category} onChange={(e) => set({ ...p, category: e.target.value })}>
              <option value="">Sem categoria</option>
              {categories
                .filter((c) => !c.archived)
                .map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
            </select>
          </label>
          <label>Lembrete de dia inteiro{field('allDayTime', 'time', { required: true })}</label>
        </div>
        <ReminderInput value={p.reminders} onChange={(reminders) => set({ ...p, reminders })} />
        {Object.entries({
          toasts: 'Mostrar avisos na tela',
          onLogin: 'Apresentar lembretes ao entrar',
          summary: 'Resumo de compromissos de hoje',
          overdue: 'Avisar sobre tarefas atrasadas',
          sound: 'Som de notificação',
        }).map(([k, label]) => (
          <label key={k} className="cal-check">
            <input type="checkbox" checked={p[k]} onChange={(e) => set({ ...p, [k]: e.target.checked })} />
            {label}
          </label>
        ))}
        <div className="cal-fields">
          <label>Silenciar a partir de{field('quietStart', 'time')}</label>
          <label>Voltar a avisar às{field('quietEnd', 'time')}</label>
        </div>
        <details>
          <summary>Gerenciar categorias</summary>
          <div className="cal-chips">
            {categories.map((c) => (
              <button type="button" key={c.id} onClick={() => edit(c)}>
                {c.name}
                {c.archived ? ' (arquivada)' : ''}
              </button>
            ))}
            <button type="button" onClick={() => edit({})}>
              ＋ Nova categoria
            </button>
          </div>
        </details>
        {err && <p role="alert">{err}</p>}
        <footer>
          <button disabled={busy} className="cal-primary">
            Salvar preferências
          </button>
        </footer>
      </form>
      {cat && (
        <CategoryEditor
          item={cat}
          close={() => edit(null)}
          saved={(c) => {
            onCategory(c);
            edit(null);
          }}
        />
      )}
    </Dialog>
  );
}
