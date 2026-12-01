import { useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { MODULES } from '../domain/modules';

const options = [...MODULES].sort((a, b) => a.power-b.power);

export function ModuleSelect({ value, onChange }: { value: number; onChange: (power: number) => void }) {
  const [open, setOpen] = useState(false);
  const [position, setPosition] = useState({ left: 0, top: 0, width: 0, maxHeight: 300 });
  const trigger = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const id = useId();
  const selected = options.find(item => item.power === value)!;

  function showMenu() {
    const rect = trigger.current!.getBoundingClientRect();
    const below = window.innerHeight-rect.bottom-12;
    const above = rect.top-12;
    const menuHeight = options.length*45+10;
    const down = below >= menuHeight || below >= above;
    const height = Math.min(menuHeight, Math.max(80, down ? below : above));
    setPosition({ left: rect.left, top: down ? rect.bottom+6 : rect.top-height-6, width: rect.width, maxHeight: height });
    setOpen(true);
  }

  useEffect(() => {
    if (!open) return;
    menu.current?.querySelector<HTMLButtonElement>('[aria-selected="true"]')?.focus();
    function outside(event: PointerEvent) {
      if (!trigger.current?.contains(event.target as Node) && !menu.current?.contains(event.target as Node)) setOpen(false);
    }
    function scroll(event: Event) {
      if (!menu.current?.contains(event.target as Node)) setOpen(false);
    }
    const close = () => setOpen(false);
    document.addEventListener('pointerdown', outside);
    window.addEventListener('resize', close);
    document.addEventListener('scroll', scroll, true);
    return () => {
      document.removeEventListener('pointerdown', outside);
      window.removeEventListener('resize', close);
      document.removeEventListener('scroll', scroll, true);
    };
  }, [open]);

  function choose(power: number) {
    onChange(power);
    setOpen(false);
    trigger.current?.focus();
  }

  return <>
    <button ref={trigger} type="button" className="module-picker-trigger" aria-label="组件额定功率" aria-haspopup="listbox" aria-expanded={open} aria-controls={open ? id : undefined}
      onClick={() => open ? setOpen(false) : showMenu()}
      onKeyDown={event => { if (event.key === 'ArrowDown' || event.key === 'ArrowUp') { event.preventDefault(); showMenu(); } }}>
      <span><strong>{selected.power} W</strong><span>{selected.width} × {selected.height} mm</span></span>
      <svg viewBox="0 0 16 16" aria-hidden="true"><path d={open ? 'm4 10 4-4 4 4' : 'm4 6 4 4 4-4'} fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/></svg>
    </button>
    {open && createPortal(<div ref={menu} id={id} className="module-picker-menu" role="listbox" aria-label="选择组件功率" style={position}
      onKeyDown={event => {
        if (event.key === 'Escape') { event.preventDefault(); setOpen(false); trigger.current?.focus(); }
        if (event.key === 'Tab') setOpen(false);
        if (['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) {
          event.preventDefault();
          const buttons = [...menu.current!.querySelectorAll<HTMLButtonElement>('[role="option"]')];
          const current = buttons.indexOf(document.activeElement as HTMLButtonElement);
          const next = event.key === 'Home' ? 0 : event.key === 'End' ? buttons.length-1 : (current+(event.key === 'ArrowDown' ? 1 : -1)+buttons.length)%buttons.length;
          buttons[next]?.focus();
        }
      }}>
      {options.map(item => <button type="button" key={item.power} role="option" aria-selected={item.power === value} tabIndex={-1} onClick={() => choose(item.power)}>
        <span><strong>{item.power} W</strong><span>{item.width} × {item.height} mm</span></span>
        {item.power === value && <svg viewBox="0 0 16 16" aria-hidden="true"><path d="m3 8 3 3 7-7" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"/></svg>}
      </button>)}
    </div>, document.body)}
  </>;
}
