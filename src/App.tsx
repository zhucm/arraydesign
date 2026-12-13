import { useEffect, useMemo, useRef, useState } from 'react';
import { Scene } from './components/Scene';
import { orientationControls } from './domain/orientation';
import { ModuleSelect } from './components/ModuleSelect';
import { HandDrawing } from './components/HandDrawing';
import { notchInsetDirections, notchInsets, roofPoints, validateRoof, type RoofShape } from './domain/roof';
import { housesOf, designFromDrawings, designFromHandOutlines, evaluateHouse, siteTotals, siteCollisions, type PositionedDrawing } from './domain/site';
import type { Point } from './domain/dimensionDrawing';
import { HelpGuide } from './components/HelpGuide';
import { SavedDesigns } from './components/SavedDesigns';
import { matchingSavedDesignId, readSavedDesigns, saveLocalDesign, deleteLocalDesign, savedDesignName, type SavedDesign } from './domain/savedDesigns';
import { capacity, createLayout, initialCounts, installedCountsBySlope, validateSettings, type Settings } from './domain/layout';
import { mm, MODULES } from './domain/modules';
import { DEFAULT_SETTINGS, MAX_JSON_BYTES, SUPPLIER_SPACING_X, SUPPLIER_EDGE_X, SUPPLIER_SPACING_Y, SUPPLIER_EDGE_Y, decodeDesign, defaultDesign, parseDesign, serializeDesign, shareLink, validateDesign, type DesignDocument, type HouseDesign } from './domain/design';

const supplierSpacingY = SUPPLIER_SPACING_Y;
const defaults = DEFAULT_SETTINGS;
const initialDesign = defaultDesign();
const initialValues = Object.fromEntries(Object.entries(defaults).map(([k,v]) => [k, String(v)])) as Record<keyof Settings, string>;

function PageTitle({ownerName}:{ownerName:string}) {
  useEffect(()=>{
    const name=ownerName.trim();
    const title=name && name!=='业主'?`阳光棚 · 阵列设计 · ${name}`:'阳光棚 · 阵列设计';
    document.title=title;
    document.querySelector('meta[property="og:title"]')?.setAttribute('content',title);
  },[ownerName]);
  return null;
}

function RoofIcon() {
  return <svg viewBox="0 0 32 32" fill="none" aria-hidden="true"><path d="M4 14L16 7L28 14L16 21Z" stroke="currentColor" strokeWidth="1.6"/><path d="M7 16V25M25 16V25M16 21V28M10 11L22 18M16 7V21M22 11L10 18" stroke="currentColor" strokeWidth="1.3"/></svg>;
}

export function App() {
  const [values, setValues] = useState(initialValues);
  const [draftValues, setDraftValues] = useState({ ...initialValues, angle: '0' });
  const [arrayEdgeDrafts, setArrayEdgeDrafts] = useState<Record<string, string>>({});
  const [power, setPower] = useState(initialDesign.modulePower);
  const [counts, setCounts] = useState<{ cols: number; rows: number } | null>(null);
  const [ridgeNorthRows, setRidgeNorthRows] = useState<number | null>(null);
  const [hidden, setHidden] = useState(new Set<string>());
  const [angleInput, setAngleInput] = useState('0');
  const [supplier, setSupplier] = useState<'ja' | 'trina'>('ja');
  const [ownerName, setOwnerName] = useState(initialDesign.ownerName);
  const [editingOwner, setEditingOwner] = useState(false);
  const [mobileParametersOpen, setMobileParametersOpen] = useState(false);
  const [shared, setShared] = useState(() => new URL(window.location.href).searchParams.has('design'));
  const [loading, setLoading] = useState(() => new URL(window.location.href).searchParams.has('design'));
  const [feedback, setFeedback] = useState<{ error: boolean; text: string } | null>(null);
  useEffect(() => {
    if (!feedback) return;
    const timeout = window.setTimeout(() => setFeedback(null), 3000);
    return () => window.clearTimeout(timeout);
  }, [feedback]);
  const [shareUrl, setShareUrl] = useState<string | null>(null);
  const [sharing, setSharing] = useState(false);
  const [savedDesigns, setSavedDesigns] = useState<SavedDesign[]>([]);
  const [currentSavedId, setCurrentSavedId] = useState<string | null>(null);
  const [roof,setRoof]=useState<RoofShape|undefined>();
  const [houseRecords,setHouseRecords]=useState<HouseDesign[]>(()=>housesOf(initialDesign));
  const [activeHouseId,setActiveHouseId]=useState('house-a');
  const [positionDrafts,setPositionDrafts]=useState<Record<string,string>>({});
  const houseDrafts=useRef(new Map<string,{draftValues:typeof draftValues;arrayEdgeDrafts:Record<string,string>;positionDrafts:Record<string,string>}>());
  const [designStarted,setDesignStarted]=useState(false);
  const [sceneRevision,setSceneRevision]=useState(0);
  const sceneRef=useRef<HTMLElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const loadRequest = useRef(0);
  useEffect(() => {
    try {
      setSavedDesigns(readSavedDesigns(window.localStorage));
    }
    catch { setFeedback({ error: true, text: '无法读取本地方案，请检查浏览器的本地存储权限。' }); }
  }, []);
  const angleDraft = draftValues.angle ?? angleInput;
  const settings = useMemo(() => Object.fromEntries(Object.entries({ ...initialValues, ...values }).map(([k, v]) => [k, v.trim() === '' ? NaN : Number(v)])) as unknown as Settings, [values]);
  const inputErrors = validateSettings(settings);
  try {validateRoof(roof,settings.length,settings.width);} catch(error) {inputErrors.push((error as Error).message);}
  const spec = MODULES.find(item => item.power === power)!;
  const automatic = initialCounts(settings, spec, roof);
  const current = counts ?? automatic;
  const automaticPlacement = useMemo(() => inputErrors.length ? null : createLayout({ ...settings, arrayShiftX: 0, arrayShiftY: 0, arrayLeftInset: undefined, arrayBottomInset: undefined }, spec, current.cols, current.rows,undefined,roof), [settings, spec, current.cols, current.rows, inputErrors.length,roof]);
  const constraintDefaults = { ...defaults, maxSpacingX: SUPPLIER_SPACING_X[supplier], maxSpacingY: SUPPLIER_SPACING_Y[supplier], maxEdgeX: SUPPLIER_EDGE_X[supplier], maxEdgeY: SUPPLIER_EDGE_Y[supplier] };
  const layout = useMemo(() => inputErrors.length ? null : createLayout(settings, spec, current.cols, current.rows, ridgeNorthRows ?? undefined,roof), [settings, spec, current.cols, current.rows, inputErrors.length, ridgeNorthRows,roof]);
  useEffect(() => {
    if (!layout) return;
    if (ridgeNorthRows !== null && ridgeNorthRows !== layout.northRows) setRidgeNorthRows(layout.northRows > 0 && layout.southRows > 0 ? layout.northRows : null);
    const ids = new Set(layout.slots.map(slot => slot.id));
    setHidden(previous => {
      const next = new Set([...previous].filter(id => ids.has(id)));
      return next.size === previous.size ? previous : next;
    });
  }, [layout]);
  useEffect(() => {
    const token = new URL(window.location.href).searchParams.get('design');
    if (token === null) return;
    const request = ++loadRequest.current;
    decodeDesign(token).then(document => {
      if (loadRequest.current === request) installDesign(document);
    }).catch(error => {
      if (loadRequest.current === request) setFeedback({ error: true, text: error instanceof Error ? error.message : '分享方案读取失败。' });
    }).finally(() => { if (loadRequest.current === request) setLoading(false); });
    return () => { if (loadRequest.current === request) loadRequest.current++; };
  }, []);
  const angle = Number(angleInput);
  const angleValid = angleInput.trim() !== '' && Number.isFinite(angle) && angle >= -180 && angle <= 180;
  const controls = orientationControls(angleValid ? angle : 0);
  const insetSpan = (key: 'arrayLeftInset' | 'arrayBottomInset') => key === 'arrayLeftInset' ? settings.length*1000-(layout?.arrayWidth ?? 0) : settings.width*1000-(layout?.arrayHeight ?? 0);
  const activeStats = layout ? capacity(layout.slots, hidden, power) : { installed: 0, hidden: 0, kw: 0 };
  const slopeCounts = installedCountsBySlope(layout?.slots ?? [], hidden);
  const activeHouse=houseRecords.find(house=>house.id===activeHouseId)??houseRecords[0];
  const currentHouse:HouseDesign={...activeHouse,settings,angle,roof,grid:{...current,mode:counts?'manual':'auto',...(ridgeNorthRows!==null && layout && layout.northRows>0 && layout.southRows>0?{northRows:layout.northRows}:{})},hiddenSlots:layout?layout.slots.filter(slot=>hidden.has(slot.id)).map(slot=>slot.id):[...hidden]};
  const handOutline=(roof?roofPoints(settings,roof):[{x:-settings.length*500,y:-settings.width*500},{x:settings.length*500,y:-settings.width*500},{x:settings.length*500,y:settings.width*500},{x:-settings.length*500,y:settings.width*500}]).map(point=>({x:Math.round(point.x+settings.length*500),y:Math.round(point.y+settings.width*500)}));
  const site=useMemo(()=>houseRecords.map(house=>evaluateHouse(house.id===activeHouseId?currentHouse:house,power)),[houseRecords,activeHouseId,settings,angle,roof,counts,current.cols,current.rows,ridgeNorthRows,hidden,power]);
  const stats=siteTotals(site);
  const collisionErrors=useMemo(()=>site.length>1?siteCollisions(site,power):[],[site,power]);
  const errors = [...inputErrors];
  if (!angleValid) errors.push('朝向角度请输入 -180° 至 180°。');
  if (layout) {
    if (current.cols < 1 || current.rows < 2) errors.push('当前条件不足以生成双坡阵列，至少需要 1 列、2 行。');
    if (!roof && layout.xPosts.error) errors.push(`${controls.horizontalCount === 'cols' ? '东西' : '南北'}方向：${layout.xPosts.error}`);
    if (!roof && layout.yPosts.error) errors.push(`${controls.horizontalCount === 'cols' ? '南北' : '东西'}方向：${layout.yPosts.error}`);
    errors.push(...layout.geometryErrors.map(error=>error.replace(/[北东南西](?=侧)/g,side=>'北东南西'[('北东南西'.indexOf(side)+controls.quarter)%4])));
  }
  if(houseRecords.length>1) {
    const own=errors.splice(0).map(error=>`${activeHouse.name}：${error}`);
    errors.push(...own,...site.filter(item=>item.house.id!==activeHouseId).flatMap(item=>item.errors.map(error=>`${item.house.name}：${error}`)),...collisionErrors);
  }
  const valid = errors.length === 0;
  const hasPosts = !!layout?.posts.length;
  const posts = layout?.posts.length ?? 0;

  function applyHouse(house:HouseDesign) {
    setActiveHouseId(house.id);setRoof(house.roof);
    const next=Object.fromEntries(Object.entries(house.settings).map(([key,value])=>[key,String(value)])) as Record<keyof Settings,string>;
    const cached=houseDrafts.current.get(house.id);
    setValues(next);setDraftValues(cached?.draftValues??{...next,angle:String(house.angle)});
    setArrayEdgeDrafts(cached?.arrayEdgeDrafts??{});setPositionDrafts(cached?.positionDrafts??{});
    setAngleInput(String(house.angle));setCounts(house.grid.mode==='manual'?{cols:house.grid.cols,rows:house.grid.rows}:null);
    setRidgeNorthRows(house.grid.northRows??null);setHidden(new Set(house.hiddenSlots));
  }
  function selectHouse(id:string) {
    if(id===activeHouseId) return;
    const target=site.find(item=>item.house.id===id)?.house;
    if(!target) return;
    houseDrafts.current.set(activeHouseId,{draftValues,arrayEdgeDrafts,positionDrafts});
    setHouseRecords(site.map(item=>item.house.id===activeHouseId?currentHouse:item.house));
    applyHouse(target);
  }
  function installDesign(document: DesignDocument, savedId: string | null = null) {
    const houses=housesOf(document);houseDrafts.current.clear();setHouseRecords(houses);applyHouse(houses[0]);
    setDesignStarted(true);
    setSceneRevision(value=>value+1);
    setArrayEdgeDrafts({});
    setCurrentSavedId(savedId);
    setPower(document.modulePower);
    setSupplier(document.supplier);
    setOwnerName(document.ownerName);
    setShareUrl(null);
  }
  function captureDesign(): DesignDocument {
    const houses=site.map(item=>item.house),first=houses[0];
    return validateDesign({...initialDesign,...first,supplier,ownerName,modulePower:power,version:houses.length>1?2:1,...(houses.length>1?{houses}:{})});
  }
  function clearSharedUrl() {
    const url = new URL(window.location.href);
    url.searchParams.delete('design');
    window.history.replaceState(null, '', url);
  }
  function resetDesign() {
    loadRequest.current++;
    installDesign(defaultDesign());
    setDesignStarted(false);
    setShared(false);
    setLoading(false);
    setFeedback(null);
    clearSharedUrl();
    if (fileInput.current) fileInput.current.value = '';
  }
  function saveDesign() {
    try {
      const document = captureDesign();
      const result = saveLocalDesign(window.localStorage, document, currentSavedId);
      setSavedDesigns(result.items);
      setCurrentSavedId(result.items[0].id);
      setFeedback({ error: false, text: `${result.updated ? '方案已更新' : '方案已保存'}：${savedDesignName(document)}` });
    } catch (error) { setFeedback({ error: true, text: error instanceof DOMException ? '未能保存，浏览器本地存储不可用或空间不足。' : error instanceof Error ? error.message : '本地方案保存失败。' }); }
  }
  function exportDesign() {
    try {
      const document=captureDesign();
      const url=URL.createObjectURL(new Blob([serializeDesign(document)+'\n'],{type:'application/json;charset=utf-8'}));
      const link=window.document.createElement('a');
      link.href=url;link.download=`${savedDesignName(document).replace(/[<>:"/\\|?*\x00-\x1f]/g,'_')}.json`;link.click();
      window.setTimeout(()=>URL.revokeObjectURL(url),1000);
      setFeedback({error:false,text:'JSON 方案已导出。'});
    } catch(error) {setFeedback({error:true,text:error instanceof Error?error.message:'JSON 方案导出失败。'});}
  }
  function replaceWithDrawing(document:DesignDocument,source:'识别尺寸'|'手绘图纸',alreadyConfirmed=false) {
    try {
      const changed=designStarted || currentSavedId!==null || shared || !!roof || !!counts || ridgeNorthRows!==null || hidden.size>0 || power!==initialDesign.modulePower || supplier!==initialDesign.supplier || ownerName!==initialDesign.ownerName || angleInput!=='0' || Object.entries(values).some(([key,value])=>value!==initialValues[key as keyof Settings]) || Object.entries(draftValues).some(([key,value])=>value!==(key==='angle'?'0':initialValues[key as keyof Settings])) || Object.keys(arrayEdgeDrafts).length>0;
      if(changed && !alreadyConfirmed && !window.confirm(`是否用${source}新建方案并替换当前场景？尚未保存的修改将丢失，已保存的方案不受影响。`)) return false;
      loadRequest.current++;
      installDesign(document);
      setShared(false);setLoading(false);setMobileParametersOpen(false);setEditingOwner(false);
      clearSharedUrl();
      setFeedback({error:false,text:`已按${source}新建方案。`});
      return true;
    } catch(error) {setFeedback({error:true,text:error instanceof Error?error.message:`无法按${source}新建方案。`});return false;}
  }
  function createFromDrawing(drawings: PositionedDrawing[]) {
    try {return replaceWithDrawing(designFromDrawings(drawings),'识别尺寸');}
    catch(error) {setFeedback({error:true,text:error instanceof Error?error.message:'无法按识别尺寸新建方案。'});return false;}
  }
  function createFromHandDrawing(outlines:Point[][]) {
    try {return replaceWithDrawing(designFromHandOutlines(outlines),'手绘图纸',true);}
    catch(error) {setFeedback({error:true,text:error instanceof Error?error.message:'无法按手绘图纸新建方案。'});return false;}
  }
  function loadLocalDesign(item: SavedDesign) {
    try {
      const document = validateDesign(item.design);
      loadRequest.current++;
      installDesign(document, item.id);
      setShared(false);
      setLoading(false);
      setMobileParametersOpen(false);
      clearSharedUrl();
      setFeedback({ error: false, text: `已加载：${savedDesignName(document)}` });
    } catch (error) { setFeedback({ error: true, text: error instanceof Error ? error.message : '本地方案加载失败。' }); }
  }
  function deleteSavedDesign(item: SavedDesign) {
    if (!window.confirm(`确定删除方案“${savedDesignName(item.design)}”？删除后无法恢复。`)) return;
    try {
      setSavedDesigns(deleteLocalDesign(window.localStorage, item.id));
      if (currentSavedId === item.id) setCurrentSavedId(null);
      setFeedback({ error: false, text: `已删除：${savedDesignName(item.design)}` });
    } catch { setFeedback({ error: true, text: '删除失败，未修改本地方案记录。' }); }
  }
  async function importDesign(file: File) {
    const request = ++loadRequest.current;
    setLoading(true);
    try {
      if (file.size > MAX_JSON_BYTES) throw new Error('方案文件不能超过 512 KiB。');
      if (!/\.json$/i.test(file.name) && file.type !== 'application/json') throw new Error('请选择 JSON 方案文件。');
      const document = parseDesign(await file.text());
      if (loadRequest.current !== request) return;
      installDesign(document);
      setShared(false);
      clearSharedUrl();
      setFeedback({ error: false, text: 'JSON 方案已导入。' });
    } catch (error) {
      if (loadRequest.current === request) setFeedback({ error: true, text: error instanceof Error ? error.message : '方案导入失败。' });
    } finally { if (loadRequest.current === request) setLoading(false); }
  }
  async function copyShare(url: string) {
    try { await navigator.clipboard.writeText(url); setFeedback({ error: false, text: '分享链接已复制。' }); }
    catch { setFeedback({ error: false, text: '链接已生成，请在分享框中选中并复制。' }); }
  }
  async function createShare() {
    setSharing(true);
    try {
      const url = await shareLink(captureDesign(), window.location.href);
      setShareUrl(url);
      await copyShare(url);
    } catch (error) { setFeedback({ error: true, text: error instanceof Error ? error.message : '生成分享链接失败。' }); }
    finally { setSharing(false); }
  }

  function changeSetting(key: keyof Settings, value: string) {
    if((key==='length' || key==='width') && roof?.kind==='polygon') {
      const next=Number(value),previous=Number(values[key]);
      if(Number.isFinite(next) && next>=0.4 && next<=100 && Number.isFinite(previous) && previous>0) {
        const axis=key==='length'?'x':'y',maximum=previous*1000;
        setRoof({...roof,points:roof.points.map(point=>({...point,[axis]:point[axis]===Math.round(maximum)?Math.round(next*1000):Math.round(point[axis]*next/previous)}))});
      }
    }
    setDraftValues(previous => ({ ...previous, [key]: value }));
    setValues(previous => ({ ...previous, [key]: value }));
    if (!['arrayShiftX', 'arrayShiftY', 'arrayLeftInset', 'arrayBottomInset'].includes(key)) setCounts(null);
  }
  function changeSupplier(value: 'ja' | 'trina') {
    houseDrafts.current.clear();
    setSupplier(value);
    setHouseRecords(previous=>previous.map(house=>house.id===activeHouseId?house:{...house,settings:{...house.settings,maxSpacingX:SUPPLIER_SPACING_X[value],maxSpacingY:supplierSpacingY[value],maxEdgeX:SUPPLIER_EDGE_X[value],maxEdgeY:SUPPLIER_EDGE_Y[value]},grid:{...house.grid,mode:'auto'}}));
    changeSetting('maxSpacingX', String(SUPPLIER_SPACING_X[value]));
    changeSetting('maxEdgeX', String(SUPPLIER_EDGE_X[value]));
    changeSetting('maxSpacingY', String(supplierSpacingY[value]));
    changeSetting('maxEdgeY', String(SUPPLIER_EDGE_Y[value]));
  }
  function changePower(next:number) {
    const nextSpec=MODULES.find(item=>item.power===next)!;
    const changedSize=spec.width!==nextSpec.width || spec.height!==nextSpec.height;
    setPower(next);
    if(changedSize) {
      houseDrafts.current.clear();setCounts(null);setRidgeNorthRows(null);setHidden(new Set());
      setHouseRecords(previous=>previous.map(house=>house.id===activeHouseId?house:{...house,grid:{...initialCounts(house.settings,nextSpec,house.roof),mode:'auto'},hiddenSlots:[]}));
    }
  }
  function changeCount(axis: 'cols' | 'rows', delta: number) {
    const next = { ...current, [axis]: Math.max(axis === 'cols' ? 1 : 2, current[axis] + delta) };
    setCounts(next);
    if (!inputErrors.length) {
      const nextLayout = createLayout(settings, spec, next.cols, next.rows, ridgeNorthRows ?? undefined,roof);
      if (ridgeNorthRows !== null) setRidgeNorthRows(nextLayout.northRows);
      const ids = new Set(nextLayout.slots.map(slot => slot.id));
      setHidden(previous => new Set([...previous].filter(id => ids.has(id))));
    }
  }
  function resetAutomaticLayout() {
    setRidgeNorthRows(null);
    setArrayEdgeDrafts({});
    const { arrayLeftInset, arrayBottomInset, ...remainingValues } = values;
    const { arrayLeftInset: leftDraft, arrayBottomInset: bottomDraft, ...remainingDrafts } = draftValues;
    setValues({ ...remainingValues, arrayShiftX: '0', arrayShiftY: '0' } as Record<keyof Settings, string>);
    setDraftValues({ ...remainingDrafts, arrayShiftX: '0', arrayShiftY: '0' } as typeof draftValues);
    setCounts(null);
    setHidden(new Set());
  }
  function toggle(id: string) { setHidden(previous => { const next = new Set(previous); if (next.has(id)) next.delete(id); else next.add(id); return next; }); }
  function changeRidge(northRows: number) {
    if (!layout || northRows === layout.northRows) return;
    const nextLayout = createLayout(settings, spec, current.cols, current.rows, northRows,roof);
    const hiddenPositions = new Set(layout.slots.filter(slot => hidden.has(slot.id)).map(slot => slot.row*current.cols+slot.col));
    setHidden(new Set(nextLayout.slots.filter(slot => hiddenPositions.has(slot.row*current.cols+slot.col)).map(slot => slot.id)));
    setRidgeNorthRows(nextLayout.northRows);
  }
  function toggleHouse(id:string,slot:string) {
    if(id===activeHouseId) {toggle(slot);return;}
    const item=site.find(item=>item.house.id===id);
    if(!item) return;
    const hidden=new Set(item.house.hiddenSlots);if(hidden.has(slot)) hidden.delete(slot);else hidden.add(slot);
    const updated={...item.house,hiddenSlots:[...hidden]};
    selectHouse(id);setHouseRecords(previous=>previous.map(house=>house.id===id?updated:house));applyHouse(updated);
  }
  function ridgeHouse(id:string,rows:number) {
    if(id===activeHouseId) {changeRidge(rows);return;}
    const item=site.find(item=>item.house.id===id);
    if(!item?.layout) return;
    const next=createLayout(item.house.settings,spec,item.house.grid.cols,item.house.grid.rows,rows,item.house.roof);
    const positions=new Set(item.layout.slots.filter(slot=>item.house.hiddenSlots.includes(slot.id)).map(slot=>slot.row*item.house.grid.cols+slot.col));
    const updated={...item.house,grid:{...item.house.grid,northRows:next.northRows},hiddenSlots:next.slots.filter(slot=>positions.has(slot.row*item.house.grid.cols+slot.col)).map(slot=>slot.id)};
    selectHouse(id);setHouseRecords(previous=>previous.map(house=>house.id===id?updated:house));applyHouse(updated);
  }
  function positionField(axis:'x'|'y') {
    const title=axis==='x'?'房屋东西位置':'房屋南北位置',applied=String(Math.round(activeHouse[axis]));
    const draft=positionDrafts[axis]??applied;
    const apply=(value:string)=>{
      const numeric=Number(value);
      if(!value.trim() || !Number.isFinite(numeric) || Math.abs(numeric)>1000000) {setFeedback({error:true,text:'房屋位置请输入 -1000000–1000000 mm。'});return;}
      setHouseRecords(previous=>previous.map(house=>house.id===activeHouseId?{...house,[axis]:Math.round(numeric)}:house));
      setPositionDrafts(previous=>({...previous,[axis]:String(Math.round(numeric))}));
    };
    const base=draft.trim() && Number.isFinite(Number(draft)) && Math.abs(Number(draft))<=1000000?Number(draft):activeHouse[axis];
    return <div className="field"><label htmlFor={`house-position-${axis}`}>{title}</label><div className={`stepper constraint-stepper ${draft!==applied?'is-pending':''}`}>
      <button aria-label={`减少${title}10毫米`} onClick={()=>apply(String(Math.max(-1000000,base-10)))}>−</button>
      <div className="stepper-input"><input id={`house-position-${axis}`} aria-label={title} type="number" min="-1000000" max="1000000" step="10" value={draft} onChange={event=>setPositionDrafts(previous=>({...previous,[axis]:event.target.value}))} onBlur={()=>{if(draft!==applied) apply(draft);}} onKeyDown={event=>{if(event.key==='Enter') {event.preventDefault();apply(draft);}}}/><span>mm</span></div>
      <button aria-label={`增加${title}10毫米`} onClick={()=>apply(String(Math.min(1000000,base+10)))}>+</button>
    </div></div>;
  }
  function field(key: keyof Settings, title: string, unit: string, min: number, max: number, step = 10, reverseTotal?: number) {
    const arrayEdge = key === 'arrayLeftInset' || key === 'arrayBottomInset';
    const roofInset = key === 'minRoofInsetWest' || key === 'minRoofInsetEast' || key === 'minRoofInsetNorth' || key === 'minRoofInsetSouth';
    const automaticValue = key === 'arrayLeftInset' || key === 'arrayBottomInset' ? String(Math.round(layout?.[key] ?? 0)) : initialValues[key];
    const localValue = values[key] ?? automaticValue;
    const arrayValue = Number(values[key] ?? layout?.[key as 'arrayLeftInset' | 'arrayBottomInset'] ?? 0);
    const actualInset = layout && (key === 'minRoofInsetWest' ? layout.xPosts.roofInsetStart : key === 'minRoofInsetEast' ? layout.xPosts.roofInsetEnd : key === 'minRoofInsetNorth' ? layout.yPosts.roofInsetStart : key === 'minRoofInsetSouth' ? layout.yPosts.roofInsetEnd : 0);
    const hasInset = layout && (key === 'minRoofInsetWest' || key === 'minRoofInsetEast' ? layout.xPosts.positions.length : layout.yPosts.positions.length);
    const appliedValue = arrayEdge ? String(Math.round(reverseTotal === undefined ? arrayValue : reverseTotal-arrayValue)) : roofInset && hasInset ? String(Math.round(actualInset!)) : localValue;
    const draftKey = arrayEdge ? title : key;
    const inputId = `constraint-${key}${arrayEdge ? reverseTotal === undefined ? '-start' : '-end' : ''}`;
    const draft = arrayEdge || roofInset ? arrayEdgeDrafts[draftKey] ?? appliedValue : draftValues[key] ?? appliedValue;
    const apply = (value: string) => {
      changeSetting(key, reverseTotal === undefined || value.trim() === '' ? value : String(reverseTotal-Number(value)));
      if (arrayEdge || roofInset) setArrayEdgeDrafts(previous => { const next = { ...previous }; delete next[draftKey]; return next; });
    };
    const numericDraft = draft.trim() === '' ? NaN : Number(draft);
    const defaultLocal = arrayEdge ? automaticPlacement?.[key as 'arrayLeftInset' | 'arrayBottomInset'] : constraintDefaults[key];
    const defaultValue = arrayEdge && defaultLocal !== undefined ? Math.round(reverseTotal === undefined ? defaultLocal : reverseTotal-defaultLocal) : defaultLocal;
    const comparedValue = roofInset && arrayEdgeDrafts[draftKey] === undefined ? Number(localValue) : numericDraft;
    const modified = Number.isFinite(comparedValue) && defaultValue !== undefined && Math.abs(comparedValue-defaultValue)>1e-7;
    const applied = Number(appliedValue);
    const constraintValue = roofInset && arrayEdgeDrafts[draftKey] === undefined ? Number(localValue) : numericDraft;
    const base = Number.isFinite(constraintValue) && constraintValue >= min && constraintValue <= max ? constraintValue : Number.isFinite(applied) && applied >= min && applied <= max ? applied : defaults[key] ?? 0;
    const adjust = (delta: number) => apply(String(Math.max(min, Math.min(max, Number((base+delta).toFixed(6))))));
    return <div className="field"><label htmlFor={inputId}>{title}</label><div className={`stepper constraint-stepper ${draft !== appliedValue ? 'is-pending' : ''}`}>
      <button aria-label={`减少${title}10毫米`} title="减少 10 mm" disabled={base <= min} onClick={() => adjust(-step)}>−</button>
      <div className="stepper-input"><input id={inputId} className={modified ? 'is-modified' : undefined} onBlur={() => { if (draft !== appliedValue || roofInset && arrayEdgeDrafts[draftKey] !== undefined) apply(draft); }} type="number" aria-label={title} title={roofInset ? '显示立柱中心到房屋边缘的距离' : undefined} value={draft} onChange={e => arrayEdge || roofInset ? setArrayEdgeDrafts(previous => ({ ...previous, [draftKey]: e.target.value })) : setDraftValues(previous => ({ ...previous, [key]: e.target.value }))} onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); if (draft !== appliedValue || roofInset && arrayEdgeDrafts[draftKey] !== undefined) apply(draft); } }} min={min} max={max} step={arrayEdge || roofInset ? 'any' : step} /><span>{unit}</span></div>
      <button aria-label={`增加${title}10毫米`} title="增加 10 mm" disabled={base >= max} onClick={() => adjust(step)}>+</button>
    </div></div>;
  }
  function notchField(axis:'x'|'y') {
    if(roof?.kind!=='l') return null;
    const key=axis==='x'?'notchInsetX':'notchInsetY';
    const title=`凹口${notchInsetDirections(roof,controls.quarter)[axis]}边距`;
    const applied=notchInsets(settings,roof)[axis];
    const inherited=notchInsets(settings,{...roof,notchInsetX:undefined,notchInsetY:undefined})[axis];
    const draft=arrayEdgeDrafts[key]??String(applied);
    const numeric=draft.trim()===''?NaN:Number(draft);
    const base=Number.isFinite(numeric)&&numeric>=100&&numeric<=10000?numeric:Number.isFinite(applied)&&applied>=100&&applied<=10000?applied:100;
    const apply=(value:string)=>{
      const next=value.trim()===''?NaN:Number(value);
      setRoof(previous=>previous?{...previous,[key]:next}:previous);
      setArrayEdgeDrafts(previous=>({...previous,[key]:Number.isFinite(next)?String(next):value}));
    };
    const adjust=(step:number)=>apply(String(Math.max(100,Math.min(10000,base+step))));
    return <div className="field" key={key}><label htmlFor={key}>{title}</label><div className={`stepper constraint-stepper ${draft!==String(applied)?'is-pending':''}`}>
      <button aria-label={`减少${title}10毫米`} title="减少 10 mm" disabled={base<=100} onClick={()=>adjust(-10)}>−</button>
      <div className="stepper-input"><input id={key} type="number" aria-label={title} min="100" max="10000" step="10" value={draft} className={Number.isFinite(numeric)&&numeric!==inherited?'is-modified':undefined} onChange={event=>setArrayEdgeDrafts(previous=>({...previous,[key]:event.target.value}))} onBlur={()=>{if(draft!==String(applied)) apply(draft);}} onKeyDown={event=>{if(event.key==='Enter') {event.preventDefault();apply(draft);}}}/><span>mm</span></div>
      <button aria-label={`增加${title}10毫米`} title="增加 10 mm" disabled={base>=10000} onClick={()=>adjust(10)}>+</button>
    </div></div>;
  }
  function applyAngle(value: string) {
    setArrayEdgeDrafts({});
    setAngleInput(value);
    setDraftValues(previous => ({ ...previous, angle: value }));
  }
  function houseValue(key: 'length' | 'width') {
    const draft = draftValues[key].trim() === '' ? NaN : Number(draftValues[key]);
    if (Number.isFinite(draft) && draft >= 0.4 && draft <= 100) return draft;
    const applied = Number(values[key]);
    return Number.isFinite(applied) && applied >= 0.4 && applied <= 100 ? applied : defaults[key];
  }
  function adjustHouse(key: 'length' | 'width', delta: number) {
    changeSetting(key, String(Math.max(0.4, Math.min(100, Math.round((houseValue(key)+delta)*10)/10))));
  }
  function houseField(key: 'length' | 'width', title: string) {
    const name = key === 'length' ? '房屋长' : '房屋宽';
    return <div className="field"><label htmlFor={`house-${key}`}>{title}</label><div className={`stepper constraint-stepper ${draftValues[key] !== values[key] ? 'is-pending' : ''}`}>
      <button aria-label={`减少${name}0.1米`} title="减少 0.1 m" disabled={houseValue(key) <= 0.4} onClick={() => adjustHouse(key, -0.1)}>−</button>
      <div className="stepper-input"><input id={`house-${key}`} onBlur={() => { if (draftValues[key] !== values[key]) changeSetting(key, draftValues[key]); }} type="number" aria-label={title} min="0.4" max="100" step="0.1" value={draftValues[key]} onChange={e => setDraftValues(previous => ({ ...previous, [key]: e.target.value }))} onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); changeSetting(key, draftValues[key]); } }} /><span>m</span></div>
      <button aria-label={`增加${name}0.1米`} title="增加 0.1 m" disabled={houseValue(key) >= 100} onClick={() => adjustHouse(key, 0.1)}>+</button>
    </div></div>;
  }

  let activeSavedId: string|null=null;
  try {activeSavedId=matchingSavedDesignId(savedDesigns,captureDesign());} catch { /* 无效参数没有对应的已保存方案。 */ }
  return <div className="app-shell">
    <PageTitle ownerName={ownerName}/>
    <header className="app-header">
      <div className="brand"><div className="brand-mark"><RoofIcon /></div><div><h1>阳光棚<span>阵列设计</span></h1><p>SOLAR CANOPY PLANNER</p></div></div>
      <div className="project-title">{editingOwner ? <input autoFocus aria-label="编辑业主名称" value={ownerName} maxLength={80} onChange={event => setOwnerName(event.target.value)} onBlur={() => { setOwnerName(value => value.trim() || '业主'); setEditingOwner(false); }} onKeyDown={event => { if (event.key === 'Enter') { event.preventDefault(); event.currentTarget.blur(); } if (event.key === 'Escape') { setOwnerName(value => value.trim() || '业主'); setEditingOwner(false); } }} /> : <><span role="button" tabIndex={0} aria-label="点击标题编辑业主名称" onClick={() => setEditingOwner(true)} onKeyDown={event => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); setEditingOwner(true); } }}>{supplier === 'ja' ? '晶澳' : '天合'}-{ownerName.trim() || '业主'}-{stats.installed}块-{power}W</span><button aria-label="编辑业主名称" title="编辑业主名称" onClick={() => setEditingOwner(true)}><svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="m14 5 5 5M4 20l4.5-1 11-11a2.1 2.1 0 0 0-3-3l-11 11L4 20Z" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"/></svg></button></>}</div>
      <div className="header-actions">
        <SavedDesigns items={savedDesigns} onLoad={loadLocalDesign} onDelete={deleteSavedDesign} disabled={loading} activeId={activeSavedId} />
        <button className="icon-action" aria-label="保存设计" title="保存到我的设计" onClick={saveDesign} disabled={loading}><svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M4 3h13l4 4v14H3V3h1Zm3 0v6h10V3M7 21v-8h10v8" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round"/></svg></button>
        <button className="icon-action" aria-label="导出 JSON" title="导出 JSON" onClick={exportDesign} disabled={loading}><svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M12 3v12m0 0 4-4m-4 4-4-4M5 17v4h14v-4" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"/></svg></button>
        <button className="icon-action" aria-label="导入 JSON" title="导入 JSON" onClick={() => fileInput.current?.click()} disabled={loading}><svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M12 15V3m0 0 4 4m-4-4L8 7M5 14v6h14v-6" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"/></svg></button>
        <button className="primary-button icon-action" aria-label={sharing ? '正在生成分享链接' : '分享方案'} title={sharing ? '正在生成分享链接' : '分享方案'} onClick={createShare} disabled={loading || sharing}><svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="m8 10 8-5M8 14l8 5" stroke="currentColor" strokeWidth="1.7"/><circle cx="5" cy="12" r="3" stroke="currentColor" strokeWidth="1.7"/><circle cx="19" cy="4" r="3" stroke="currentColor" strokeWidth="1.7"/><circle cx="19" cy="20" r="3" stroke="currentColor" strokeWidth="1.7"/></svg></button>
        <HelpGuide />
        <a className="icon-action home-action" href="https://yotooapp.com/" target="_blank" rel="noopener noreferrer" aria-label="在新标签页打开首页" title="首页">
          <svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="m3 10 9-7 9 7M5 9v11h5v-6h4v6h5V9" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"/></svg>
        </a>
      </div>
      <input ref={fileInput} type="file" accept=".json,application/json" aria-label="导入 JSON 方案文件" hidden onChange={event => { const file = event.target.files?.[0]; event.target.value = ''; if (file) void importDesign(file); }} />
      {shareUrl && <div className="share-panel" role="dialog" aria-label="分享方案" onKeyDown={event => { if (event.key === 'Escape') setShareUrl(null); }}>
        <div className="share-panel-heading"><strong>分享当前方案</strong><button aria-label="关闭分享" onClick={() => setShareUrl(null)}>×</button></div>
        <p>打开链接即可还原当前房屋和组件排布。</p>
        <div className="share-link-row"><input aria-label="分享链接" readOnly value={shareUrl} onFocus={event => event.target.select()} /><button onClick={() => copyShare(shareUrl)}>复制链接</button></div>
        {['localhost', '127.0.0.1', '[::1]', '::1'].includes(new URL(shareUrl).hostname) && <p className="local-share-note">当前为本机地址，其他设备无法直接打开。请在可访问的网站地址上生成跨设备分享链接。</p>}
      </div>}
    </header>
    {shared && <div className="shared-banner"><div><strong>正在查看分享方案</strong><span>从默认参数开始，设计自己的阳光棚。</span></div><button className="primary-button" onClick={resetDesign}>我也来设计</button></div>}
    {feedback && <div className={`feedback-toast${feedback.error ? ' is-error' : ''}`} role={feedback.error ? 'alert' : 'status'}><span>{feedback.text}</span><button aria-label="关闭消息" onClick={() => setFeedback(null)}>×</button></div>}
    <main className={`workspace${shared ? ' is-shared' : ''}`} aria-busy={loading}>
      {loading && <div className="loading-overlay" role="status">正在载入方案…</div>}
      {!shared && mobileParametersOpen && <button className="mobile-parameters-backdrop" aria-label="关闭设计参数窗口" onClick={() => setMobileParametersOpen(false)} />}
      <section ref={sceneRef} className="design-area" aria-label="设计场景">
        <div className="canvas-toolbar">
          <div><span className="view-icon">▦</span><strong>组件与立柱排布</strong><span className="view-badge">俯视图</span></div>
          <div>
            {!valid && <div className="validation-badge warning"><span />排布需要调整</div>}
            <HandDrawing currentOutline={handOutline} onDesign={createFromHandDrawing} onError={message => setFeedback({error:true,text:message})}/>
          </div>
        </div>
        {(layout || site.find(item=>item.layout)?.layout) && site.some(item=>(item.layout?.slots.length??0)>0) ? <Scene key={sceneRevision} layout={layout??site.find(item=>item.layout)!.layout!} settings={layout?settings:site.find(item=>item.layout)!.house.settings} spec={spec} angle={angleValid ? angle : 0} hidden={hidden} onToggle={toggle} onRidgeChange={changeRidge} valid={valid} houses={houseRecords.length>1?site:undefined} activeHouseId={activeHouseId} onSelectHouse={selectHouse} onToggleHouse={toggleHouse} onRidgeHouse={ridgeHouse} /> : <div className="empty-scene"><RoofIcon /><h2>调整参数，生成阳光棚阵列</h2><p>{errors[0] ?? '请输入房屋尺寸'}</p></div>}
        <div className="scene-footer"><div className="color-keys"><span><i className="key-roof" />屋顶</span><span><i className="key-module" />安装组件</span><span><i className="key-placeholder" />空置占位</span><span><i className="key-post" />立柱</span></div><span>立柱 200 × 200 mm · 中心线测量</span></div>
        <section className={`results${houseRecords.length>1?' multi-house-results':''}`} aria-label="实时计算结果" aria-live="polite">
          <div className="result-capacity"><span>{houseRecords.length>1?valid?'总安装容量':'预估总容量':valid?'额定装机容量':'预估容量 · 排布待调整'}</span><strong data-testid="capacity">{stats.kw.toFixed(3)}<small> kW</small></strong><p>{stats.installed} 块 × {power} W ÷ 1000</p></div>
          <div><span>{houseRecords.length>1?'安装总数':valid ? '实际安装' : '选中组件'}</span><strong data-testid="installed">{stats.installed}<small> 块</small></strong><p>占位 {stats.slots} · 空置 {stats.hidden}</p>{houseRecords.length===1 && <p className="installed-slope-counts"><span>{controls.firstSlope}坡 {slopeCounts.north} 块</span><span>{controls.secondSlope}坡 {slopeCounts.south} 块</span></p>}</div>
          <div><span>组件阵列</span>{houseRecords.length>1?<div className="house-result-list">{site.map(item=>{const grid=item.house.grid;return <div key={item.house.id} data-house-array={item.house.id}><span>{item.house.name}</span><b>{grid.cols}列 × {grid.rows}行</b></div>;})}</div>:<><strong>{current.cols}<small> 列 × </small>{current.rows}<small> 行</small></strong><p>{controls.firstSlope} {layout?.northRows ?? 0} 排 / {controls.secondSlope} {layout?.southRows ?? 0} 排</p></>}</div>
          <div><span>{hasPosts && !valid ? '预览立柱' : '立柱数量'}</span>{houseRecords.length>1?<div className="house-result-list">{site.map(item=><div key={item.house.id} data-house-posts={item.house.id}><span>{item.house.name}</span><b>{item.layout?.posts.length??'—'} 根</b></div>)}</div>:<><strong data-testid="posts">{hasPosts ? posts : '—'}<small> 根</small></strong><p>{hasPosts && layout ? roof?.kind==='l' ? 'L 形分区柱网 · 接缝共柱' : roof?.kind==='polygon' ? '正交多边形分区柱网' : `东西 ${controls.horizontalCount === 'cols' ? layout.xPosts.positions.length : layout.yPosts.positions.length} × 南北 ${controls.horizontalCount === 'cols' ? layout.yPosts.positions.length : layout.xPosts.positions.length}` : '等待有效排布'}</p></>}</div>
        </section>
      </section>
      <aside id="design-parameters" className={`parameters ${valid ? '' : 'has-errors'}${mobileParametersOpen ? ' is-mobile-open' : ''}`} aria-label="设计参数">
        <div className="parameters-header"><div><h2>设计参数</h2><p>调整尺寸，实时更新排布</p></div><div className="supplier-options" role="radiogroup" aria-label="方案商">{([['ja', '晶澳'], ['trina', '天合']] as const).map(([value, name]) => <label key={value}><input type="radio" name="supplier" value={value} checked={supplier === value} onChange={() => changeSupplier(value)} />{name}</label>)}</div><button className="mobile-parameters-close" aria-label="关闭设计参数" onClick={() => setMobileParametersOpen(false)}>×</button></div>
        <div className="parameter-body">
          {houseRecords.length>1 && <div className="house-picker" role="group" aria-label="选择设计房屋">{site.map(item=><button key={item.house.id} aria-pressed={activeHouseId===item.house.id} onClick={()=>selectHouse(item.house.id)}>{item.house.name}</button>)}<p>正在编辑 {activeHouse.name}，组件规格和方案商为全部房屋共用。</p><div className="field-row">{positionField('x')}{positionField('y')}</div><p>以房屋中心定位，向东、向南为正，单位 mm。</p></div>}
          <section className="parameter-section"><div className="section-heading"><h3><em>01</em>房屋尺寸</h3></div>{roof?.kind==='l' && <p className="roof-shape-note">L 形屋面 · 凹口 {mm(roof.cutWidthMm)} × {mm(roof.cutHeightMm)} mm（房屋轴线）</p>}{roof?.kind==='polygon' && <p className="roof-shape-note">手绘正交多边形屋面</p>}<div className="field-row">{houseField('length', controls.horizontalCount === 'cols' ? '房屋长（东西）' : '房屋长（南北）')}{houseField('width', controls.horizontalCount === 'cols' ? '房屋宽（南北）' : '房屋宽（东西）')}</div><div className="house-orientation"><div className="section-heading"><h3>房屋朝向</h3><button className="text-button" onClick={() => applyAngle('0')}>归正</button></div><div className="angle-controls"><button aria-label="向左旋转90度" title="向左旋转 90°" disabled={!angleValid || angle <= -180} onClick={() => applyAngle(String(Math.max(-180, angle-90)))}>↶</button><label className={`input-wrap ${angleDraft !== angleInput ? 'is-pending' : ''}`}><input type="number" aria-label="旋转角度" onBlur={() => { if (angleDraft !== angleInput) applyAngle(angleDraft); }} min="-180" max="180" step="90" value={angleDraft} onChange={e => setDraftValues(previous => ({ ...previous, angle: e.target.value }))} onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); applyAngle(angleDraft); } }} /><span>°</span></label><button aria-label="向右旋转90度" title="向右旋转 90°" disabled={!angleValid || angle >= 180} onClick={() => applyAngle(String(Math.min(180, angle+90)))}>↷</button></div></div></section>
          <section className="parameter-section"><h3><em>02</em>组件配置</h3><ModuleSelect value={power} onChange={changePower} /></section>
          <section className="parameter-section"><div className="section-heading"><h3><em>03</em>行列调整</h3><button className="text-button" onClick={resetAutomaticLayout} disabled={!!inputErrors.length}>自动排布</button></div><div className="stepper-row">{(['cols', 'rows'] as const).map((axis, index) => <div className="stepper-field" key={axis}><span>{axis === 'cols' ? '组件列数（短边方向）' : '组件行数（长边方向）'}</span><div className="stepper"><button aria-label={index === 0 ? '减少列' : '减少行'} disabled={!!inputErrors.length || current[axis] <= (axis === 'cols' ? 1 : 2)} onClick={() => changeCount(axis, -1)}>−</button><output className={current[axis] !== automatic[axis] ? 'is-modified' : undefined} aria-label={index === 0 ? '当前列数' : '当前行数'}>{current[axis]}</output><button aria-label={index === 0 ? '增加列' : '增加行'} disabled={!!inputErrors.length || current[axis] >= 120} onClick={() => changeCount(axis, 1)}>+</button></div></div>)}</div><div className="field-row array-shift-fields">{field(controls.leftInset, '阵列西边距', 'mm', -10000, 10000, 10, controls.reverseLeft ? insetSpan(controls.leftInset) : undefined)}{field(controls.leftInset, '阵列东边距', 'mm', -10000, 10000, 10, controls.reverseLeft ? undefined : insetSpan(controls.leftInset))}</div><div className="field-row array-shift-fields">{field(controls.bottomInset, '阵列北边距', 'mm', -10000, 10000, 10, controls.reverseBottom ? undefined : insetSpan(controls.bottomInset))}{field(controls.bottomInset, '阵列南边距', 'mm', -10000, 10000, 10, controls.reverseBottom ? insetSpan(controls.bottomInset) : undefined)}</div><p className="array-shift-note">阵列需要整体偏移时设置对应方位的边距</p>{activeStats.hidden > 0 && <button className="restore-button" onClick={() => setHidden(new Set())}>恢复全部 {activeStats.hidden} 块空置组件</button>}</section>
          <section className="parameter-section"><h3><em>04</em>立柱约束</h3><div className="field-row">{field(controls.west, '西边距', 'mm', 100, 10000)}{field(controls.east, '东边距', 'mm', 100, 10000)}</div><div className="field-row">{field(controls.south, '南边距', 'mm', 100, 10000)}{field(controls.north, '北边距', 'mm', 100, 10000)}</div>{roof?.kind==='l' && <div className="field-row">{notchField('x')}{notchField('y')}</div>}<div className="field-row">{field(controls.horizontalEdge, '东西最大边距', 'mm', 0, 10000)}{field(controls.verticalEdge, '南北最大边距', 'mm', 0, 10000)}</div><div className="field-row">{field(controls.horizontalSpacing, '东西最大柱距', 'mm', 200, 10000)}{field(controls.verticalSpacing, '南北最大柱距', 'mm', 200, 10000)}</div></section>

        </div>
        {!valid && <div className="rule-status error" role="status"><strong>需调整排布参数</strong><ul>{errors.map(error => <li key={error}>{error}</li>)}</ul></div>}
      </aside>
    </main>
    <footer className="app-footer">{!shared && <button className="mobile-parameters-toggle" aria-label={mobileParametersOpen ? '收起设计参数' : '设计参数'} aria-expanded={mobileParametersOpen} aria-controls="design-parameters" onClick={() => setMobileParametersOpen(open => !open)}>{mobileParametersOpen ? '收起设计参数' : '设计参数'} <svg className={mobileParametersOpen ? 'is-open' : ''} viewBox="0 0 16 16" aria-hidden="true"><path d="m3.5 6 4.5 4 4.5-4" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/></svg></button>}</footer>
  </div>;
}




















