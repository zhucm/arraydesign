import { useEffect, useRef, useState } from 'react';
import { savedDesignName, type SavedDesign } from '../domain/savedDesigns';

export function SavedDesigns({ items, onLoad, onDelete, disabled, activeId }: { items: SavedDesign[]; onLoad: (item: SavedDesign) => void; onDelete: (item: SavedDesign) => void; disabled: boolean; activeId: string | null }) {
  const [open, setOpen] = useState(false);
  const [position, setPosition] = useState({ top: 0, left: 0 });
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    (menu.current?.querySelector<HTMLButtonElement>('[aria-current="true"]') ?? menu.current)?.focus();
    function outside(event: PointerEvent) {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    }
    const close = () => setOpen(false);
    document.addEventListener('pointerdown', outside);
    window.addEventListener('resize', close);
    return () => { document.removeEventListener('pointerdown', outside); window.removeEventListener('resize', close); };
  }, [open,activeId]);

  function toggle() {
    const rect = trigger.current!.getBoundingClientRect();
    setPosition({ top: rect.bottom+8, left: Math.max(12, Math.min(rect.left, window.innerWidth-372)) });
    setOpen(value => !value);
  }

  return <div className="saved-designs" ref={root} onKeyDown={event => {
    if (event.key === 'Escape') { event.stopPropagation(); setOpen(false); trigger.current?.focus(); }
    if (open && ['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) {
      event.preventDefault();
      const buttons = [...menu.current!.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')];
      const current = buttons.indexOf(document.activeElement as HTMLButtonElement);
      const next = event.key === 'Home' ? 0 : event.key === 'End' ? buttons.length-1 : current<0 ? event.key==='ArrowDown'?0:buttons.length-1 : (current+(event.key === 'ArrowDown' ? 1 : -1)+buttons.length)%buttons.length;
      buttons[next]?.focus();
    }
  }}>
    <button ref={trigger} type="button" className="icon-action" aria-label="我的设计" title="我的设计" aria-haspopup="menu" aria-expanded={open} aria-controls={open ? 'saved-designs-menu' : undefined} disabled={disabled} onClick={toggle}>
      <svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M3 7V5h7l2 2h9v13H3V7Z" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round"/><path d="M8 12h8M8 16h5" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round"/></svg>
    </button>
    {open && <div ref={menu} id="saved-designs-menu" className="saved-designs-menu" style={position} role="menu" tabIndex={-1} aria-label="我的设计方案">
      <div className="saved-designs-heading"><strong>我的设计</strong><span>最近 {items.length} / 10 条</span></div>
      <div className="saved-designs-list">{items.length ? items.map(item => <div key={item.id} className={`saved-design-row${item.id===activeId?' is-current':''}`} role="none"><button type="button" role="menuitem" className="saved-design-load" aria-current={item.id===activeId?'true':undefined} onClick={() => { onLoad(item); setOpen(false); trigger.current?.focus(); }}>
        <strong>{savedDesignName(item.design)}</strong><span>{new Date(item.savedAt).toLocaleString('zh-CN', { hour12: false })}</span>
      </button><button type="button" role="menuitem" className="saved-design-delete" aria-label={`删除方案 ${savedDesignName(item.design)}`} title="删除方案" onClick={() => { onDelete(item); trigger.current?.focus(); }}><svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M4 7h16M9 7V4h6v3M6 7l1 14h10l1-14M10 11v6M14 11v6" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"/></svg></button></div>) : <p>暂无方案，点击右侧保存图标记录当前设计。</p>}</div>
      <div className="saved-designs-note">仅保存在当前浏览器，点击方案即可加载。</div>
    </div>}
  </div>;
}

