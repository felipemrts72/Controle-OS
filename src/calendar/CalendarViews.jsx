import { useEffect, useRef, useState } from 'react';
import { CalendarDays, Square, CheckSquare } from 'lucide-react';
import { addDays, weekday, weekdays, localDay } from '../../shared/calendar.js';
export const format = (day, options) =>
  new Intl.DateTimeFormat('pt-BR', { ...options, timeZone: 'UTC' }).format(new Date(day + 'T12:00:00Z'));
export const startWeek = (day, first) => addDays(day, -((weekday(day) - first + 7) % 7));
export const sequence = (first, n) => Array.from({ length: n }, (_, i) => addDays(first, i));
const onDay = (items, day) => items.filter((x) => x.date <= day && (x.endDate || x.date) >= day);
export const itemKey = (i) => i.seriesId + i.original;
export function Entry({ item, open, toggle, categories, compact = false }) {
  const c = categories.find((x) => x.id === item.category);
  return (
    <div
      className={'cal-entry ' + (compact ? 'compact ' : '') + (item.completedAt ? 'done' : '')}
      style={{ '--ink': item.color || c?.color || '#547cb6' }}
    >
      {item.type === 'Tarefa' && (
        <button
          aria-label={(item.completedAt ? 'Reabrir ' : 'Concluir ') + item.title}
          onClick={() => toggle(item)}
        >
          {item.completedAt ? <CheckSquare size={15} /> : <Square size={15} />}
        </button>
      )}
      <button
        draggable={item.type === 'Compromisso'}
        onDragStart={(e) => e.dataTransfer.setData('text/calendar', itemKey(item))}
        onClick={() => open(item)}
      >
        <strong>
          {compact && item.time ? item.time + ' · ' : ''}
          {item.title}
        </strong>
        {!compact && (
          <small>
            {item.time || 'Dia inteiro'}
            {item.endTime ? ' – ' + item.endTime : ''}
            {c ? ' · ' + c.name : ''}
            {item.priority !== 'Normal' ? ' · ' + item.priority : ''}
          </small>
        )}
      </button>
    </div>
  );
}
export function Month({ day, first, today, items, select, create, mini = false, move, ...props }) {
  const start = startWeek(day.slice(0, 7) + '-01', first);
  return (
    <div className={'cal-month ' + (mini ? 'mini' : '')}>
      <div className="cal-weekdays">
        {sequence(start, 7).map((d) => (
          <span key={d}>{weekdays[weekday(d)].slice(0, 3)}</span>
        ))}
      </div>
      <div className="cal-month-grid">
        {sequence(start, 42).map((d) => {
          const events = onDay(items, d);
          return (
            <div
              key={d}
              className={
                'cal-cell ' +
                (d.slice(0, 7) !== day.slice(0, 7) ? 'outside ' : '') +
                (d === today ? 'today ' : '') +
                (d === day ? 'selected' : '')
              }
              onClick={() => (mini ? select(d) : create(d))}
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault();
                move?.(e.dataTransfer.getData('text/calendar'), d);
              }}
            >
              <button
                className="cal-number"
                aria-label={format(d, { dateStyle: 'full' })}
                aria-current={d === today ? 'date' : undefined}
                onClick={(e) => {
                  e.stopPropagation();
                  select(d);
                }}
              >
                {+d.slice(-2)}
              </button>
              {!mini && (
                <div onClick={(e) => e.stopPropagation()} className="cal-cell-items">
                  {events.slice(0, 2).map((i) => (
                    <Entry key={itemKey(i)} compact item={i} {...props} />
                  ))}
                  {events.length > 2 && (
                    <button className="cal-more" onClick={() => select(d)}>
                      +{events.length - 2} mais
                    </button>
                  )}
                </div>
              )}
              {!mini && (
                <div className="cal-dots">
                  {events.slice(0, 3).map((i) => (
                    <i
                      key={itemKey(i)}
                      style={{
                        background:
                          i.color || props.categories.find((c) => c.id === i.category)?.color || '#547cb6',
                      }}
                    />
                  ))}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
export function List({ items, day, empty = 'Nenhum registro neste período.', ...props }) {
  if (!items.length)
    return (
      <div className="cal-empty">
        <CalendarDays size={26} />
        <span>{empty}</span>
      </div>
    );
  const dates = [...new Set(items.map((i) => i.date))];
  return (
    <div className="cal-list">
      {dates.map((d) => (
        <section key={d}>
          <h3>
            {d === day ? 'Hoje' : d === addDays(day, 1) ? 'Amanhã' : format(d, { weekday: 'long' })}
            <small>{format(d, { day: 'numeric', month: 'long' })}</small>
          </h3>
          {items
            .filter((i) => i.date === d)
            .map((i) => (
              <Entry key={itemKey(i)} item={i} {...props} />
            ))}
        </section>
      ))}
    </div>
  );
}
const minutes = (t) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
export const clock = (m) =>
  String(Math.floor(m / 60) % 24).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0');
function place(items, day) {
  let group = [],
    ends = [],
    out = [];
  function flush() {
    out.push(...group.map((i) => ({ ...i, columns: ends.length })));
    group = [];
    ends = [];
  }
  for (const item of items.sort((a, b) => a.time.localeCompare(b.time))) {
    const begin = item.date < day ? 0 : minutes(item.time);
    const end = item.endDate > day ? 1440 : item.endTime ? minutes(item.endTime) : Math.min(1440, begin + 30);
    if (ends.length && Math.max(...ends) <= begin) flush();
    let column = ends.findIndex((e) => e <= begin);
    if (column < 0) column = ends.length;
    ends[column] = end;
    group.push({ item, begin, end, column });
  }
  flush();
  return out;
}
export function Timeline({ dates, items, prefs, create, move, resize, ...props }) {
  const [now, setNow] = useState(() => new Date());
  const selection = useRef(null);
  const [focusDay, setFocusDay] = useState(dates[0]);
  const mobileDay = dates.includes(focusDay) ? focusDay : dates[0];
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 60000);
    return () => clearInterval(t);
  }, []);
  const time = minutes(
    new Intl.DateTimeFormat('en-GB', { timeZone: prefs.zone, hour: '2-digit', minute: '2-digit' }).format(
      now,
    ),
  );
  const today = localDay(prefs.zone, now);
  const timed = dates.map((d) =>
    place(
      onDay(items, d).filter((i) => i.time),
      d,
    ),
  );
  const from = Math.floor(Math.min(minutes(prefs.workStart), ...timed.flat().map((i) => i.begin)) / 60);
  const to = Math.ceil(Math.max(minutes(prefs.workEnd), ...timed.flat().map((i) => i.end)) / 60);
  const hours = Array.from({ length: to - from }, (_, i) => from + i);
  return (
    <div className={'cal-timeline ' + (dates.length === 7 ? 'week' : '')} style={{ '--days': dates.length }}>
      {dates.length === 7 && (
        <div className="cal-week-mobile">
          <div className="cal-tools">
            {dates.map((d) => (
              <button key={d} aria-pressed={d === mobileDay} onClick={() => setFocusDay(d)}>
                {format(d, { weekday: 'narrow' })}
                <b>{+d.slice(-2)}</b>
              </button>
            ))}
          </div>
          <List day={today} items={onDay(items, mobileDay)} {...props} />
          <button onClick={() => create(mobileDay, prefs.workStart)}>Adicionar horário</button>
        </div>
      )}
      <div className="cal-timehead">
        <span></span>
        {dates.map((d) => (
          <strong key={d}>
            {format(d, { weekday: 'short' })}
            <b>{+d.slice(-2)}</b>
          </strong>
        ))}
      </div>
      <div className="cal-timehead cal-allday">
        <small>Dia inteiro</small>
        {dates.map((d) => (
          <div key={d}>
            {onDay(items, d)
              .filter((i) => !i.time)
              .map((i) => (
                <Entry key={itemKey(i)} compact item={i} {...props} />
              ))}
          </div>
        ))}
      </div>
      <div className="cal-columns">
        <div>
          {hours.map((h) => (
            <small key={h}>{clock(h * 60)}</small>
          ))}
        </div>
        {dates.map((d, index) => (
          <div key={d} className="cal-track">
            {hours.map((h) => (
              <button
                key={h}
                aria-label={'Criar em ' + d + ' às ' + clock(h * 60)}
                onPointerDown={(e) => {
                  if (e.pointerType === 'mouse') selection.current = { d, h };
                }}
                onPointerUp={() => {
                  const start = selection.current;
                  if (start?.d === d && start.h !== h) {
                    selection.current = null;
                    create(d, clock(Math.min(start.h, h) * 60), clock((Math.max(start.h, h) + 1) * 60));
                  } else selection.current = null;
                }}
                onClick={() => create(d, clock(h * 60))}
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => move(e.dataTransfer.getData('text/calendar'), d, clock(h * 60))}
              />
            ))}
            {timed[index].map(({ item, begin, end, column, columns }) => (
              <div
                className="cal-block"
                key={itemKey(item)}
                style={{
                  top: begin - from * 60 + 'px',
                  height: Math.max(15, end - begin) + 'px',
                  left: (column * 100) / columns + '%',
                  width: 100 / columns + '%',
                }}
              >
                <Entry item={item} compact {...props} />
                {item.type === 'Compromisso' && (
                  <button
                    className="cal-resize"
                    aria-label={'Alterar término de ' + item.title}
                    onPointerDown={(e) => {
                      e.currentTarget.setPointerCapture(e.pointerId);
                      selection.current = { y: e.clientY };
                    }}
                    onPointerUp={(e) => {
                      const y = selection.current?.y;
                      selection.current = null;
                      if (y != null)
                        resize(
                          item,
                          d,
                          Math.min(1439, Math.max(begin + 1, end + Math.round((e.clientY - y) / 15) * 15)),
                        );
                    }}
                    onClick={(e) => {
                      if (!e.detail) resize(item, d, end);
                    }}
                  />
                )}
              </div>
            ))}
            {d === today && time >= from * 60 && time < to * 60 && (
              <i className="cal-now" style={{ top: time - from * 60 + 'px' }} />
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
