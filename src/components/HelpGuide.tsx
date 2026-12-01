import { useEffect, useRef, useState } from 'react';

const features = [
  ['尺寸与输入', '房屋尺寸用 m，其余尺寸用 mm。输入后按回车或离开输入框应用。切换方案商会重置柱距和悬挑上限。'],
  ['识别尺寸图', '粘贴或拖入草图，原图默认以米识别，CAD 可切换毫米；计算和尺寸图统一为 mm。逐栋核对形状、尺寸和真实相对位置，再将全部房屋导入同一个方案；识别不清的数字和未标注的间距需补充。'],
  ['手绘图纸', '工具栏帮助图标展开编号操作说明。绘制时只显示毫米数值，靠近网格会显示半透明十字吸附点；角点可直接拖动，松开后继续原工具。选择模式可框选多栋房屋，拖动房屋按网格吸附，四向最近间距以灰色虚线和数值显示。按 Delete 或删除图标需二次确认；导入前也需确认替换当前场景。'],
  ['多栋房屋', '点击房屋或参数区房屋按钮切换编辑，各栋独立布柱和调整阵列。业主、方案商和组件规格共用；汇总显示总容量、总安装块数，以及各栋的行列和柱数。保存和分享包含全部房屋。'],
  ['L 形屋面', '凹口允许组件悬挑，上限从柱中心测量。凹口两侧柱边距可单独设置，名称随朝向变化；主体外边退距分别控制。柱体留在屋面内，分区布置、共柱去重。'],
  ['立柱边距', '立柱约束中的东、西、南、北边距是柱中心到房屋边缘的距离，输入值作为最小退距参与计算，至少 100 mm。行列调整中的阵列边距是阵列边缘到房屋边缘的距离；场景中的悬挑尺寸是柱中心到组件边缘的距离。'],
  ['阵列边距', '从房屋对应边缘量到阵列边缘，正值在屋内，负值伸出屋外。调整一侧会整体移动阵列，对侧边距联动，柱位固定。'],
  ['屋脊分坡', '默认偶数排平分，奇数排南坡多一排。拖动红色屋脊线按排缝吸附，两坡各保留至少一排。'],
  ['组件避让', '单击组件切换安装或空置。空置只影响安装数量和容量，阵列边界及立柱保持。'],
  ['旋转方位', '场景上北下南固定，边距和柱距按旋转后的方位显示和操作；行始终沿组件长边，列始终沿短边。非直角按最接近的 90° 方位映射，尺寸沿房屋轴线测量。'],
  ['自动排布', '重新计算行列和阵列位置，恢复全部组件及默认分坡，清除手动阵列边距。'],
  ['方案保存', '普通打开页面时使用默认方案。可在“我的设计”中选择加载当前浏览器最近保存的 10 条方案。加载后修改再保存会更新原方案，同名覆盖。保存和分享包含阵列边距、屋脊位置、朝向及空置组件。'],
];

export function HelpGuide() {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);

  function close() {
    setOpen(false);
    trigger.current?.focus();
  }

  useEffect(() => {
    if (!open) return;
    closeButton.current?.focus();
    function outside(event: PointerEvent) {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    }
    function escape(event: KeyboardEvent) {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopImmediatePropagation();
      close();
    }
    document.addEventListener('pointerdown', outside);
    window.addEventListener('keydown', escape, true);
    return () => {
      document.removeEventListener('pointerdown', outside);
      window.removeEventListener('keydown', escape, true);
    };
  }, [open]);

  return <div className="help-guide" ref={root} onBlur={event => {
    if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget as Node)) setOpen(false);
  }}>
    <button ref={trigger} type="button" className="icon-action" aria-label="帮助信息" title="帮助信息" aria-expanded={open} aria-controls="help-guide-panel" onClick={() => setOpen(value => !value)}>
      <svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><circle cx="12" cy="12" r="9" stroke="currentColor" strokeWidth="1.7"/><path d="M9.5 9a2.5 2.5 0 1 1 4.2 1.8c-1 .8-1.7 1.2-1.7 2.7" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round"/><circle cx="12" cy="17" r="1" fill="currentColor"/></svg>
    </button>
    {open && <section id="help-guide-panel" className="help-guide-panel" role="dialog" aria-labelledby="help-guide-title">
      <div className="help-guide-heading"><div><span>SOLAR CANOPY · GUIDE</span><h2 id="help-guide-title">阳光棚 · 使用帮助</h2></div><button ref={closeButton} type="button" className="help-guide-close" aria-label="关闭帮助信息" onClick={close}>×</button></div>
      <p className="help-guide-intro">从房屋尺寸到组件排布，快速完成方案设计与分享。</p>
      <dl className="help-guide-features" tabIndex={0} aria-label="功能说明">{features.map(([title, description], index) => <div key={title}><dt><span>{String(index+1).padStart(2, '0')}</span>{title}</dt><dd>{description}</dd></div>)}</dl>
      <div className="help-guide-qr"><img src="/arraydesign/site-qr.svg" width="112" height="112" alt="扫码打开阳光棚阵列设计"/><div><h3>手机也能设计</h3><p>扫码打开，调整排布并分享方案。</p><a href="https://yotooapp.com/arraydesign/">yotooapp.com/arraydesign</a></div></div>
    </section>}
  </div>;
}




