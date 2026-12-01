import {
  Armchair, Check, ChevronDown, Circle, Copy, Download, FileImage, FileUp, FolderDown, Layers2,
  Plus, Redo2, RectangleHorizontal, ScanLine, Trash2, Undo2, Upload,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { CSSProperties, DragEvent, FormEvent } from 'react';
import { detectFloorplanOutline } from './detection/outline';
import { removeFurniture } from './domain/furniture';
import { getFloorplanScaleCmPerPixel } from './domain/model';
import type { Floorplan, Furniture } from './domain/model';
import { FurnitureEditor } from './features/furniture/FurnitureEditor';
import { PlanWorkspace } from './features/plan/PlanWorkspace';
import type { PlanView } from './features/plan/types';
import {
  downloadFurniture, downloadProject, ImportError, isImageDataUrl, mergeImport, readImport,
} from './persistence';
import type { ImportMode, ImportedArchive } from './persistence';
import { useProject } from './project/useProject';
import { LibraryResizer, libraryPanelId, loadLibraryWidth } from './ui/LibraryResizer';
import { Modal } from './ui/Modal';

const shapes = {
  rectangle: { Icon: RectangleHorizontal, className: 'shape-rectangle' },
  circle: { Icon: Circle, className: 'shape-circle' },
  composite: { Icon: Layers2, className: 'shape-composite' },
};

const imageAccept = 'image/png,image/jpeg,image/webp,image/gif,image/bmp,image/avif,.png,.jpg,.jpeg,.webp,.gif,.bmp,.avif';
const formatByExtension: Record<string, string> = {
  png: 'png', jpg: 'jpeg', jpeg: 'jpeg', webp: 'webp', gif: 'gif', bmp: 'bmp', avif: 'avif',
};

function readImageFile(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.addEventListener('load', () => {
      const value = reader.result;
      let normalized = value;
      if (typeof normalized === 'string') {
        normalized = normalized
          .replace(/^data:image\/(?:x-ms-bmp|x-bmp);/i, 'data:image/bmp;')
          .replace(/^data:image\/jpg;/i, 'data:image/jpeg;');
        const extension = file.name.toLowerCase().split('.').at(-1) ?? '';
        const format = formatByExtension[extension];
        if (format) normalized = normalized.replace(/^data:(?:application\/octet-stream)?;base64,/i, `data:image/${format};base64,`);
      }
      if (isImageDataUrl(normalized)) resolve(normalized);
      else reject(new Error('Unsupported image format'));
    }, { once: true });
    reader.addEventListener('error', () => reject(reader.error), { once: true });
    reader.readAsDataURL(file);
  });
}

function RenamePlan({ plan, onClose, onSave }: {
  plan: Floorplan;
  onClose: () => void;
  onSave: (label: string) => void;
}) {
  const [label, setLabel] = useState(plan.label);
  function submit(event: FormEvent) {
    event.preventDefault();
    const name = label.trim();
    if (name) onSave(name);
  }
  return (
    <Modal title="重命名平面图" onClose={onClose}>
      <form onSubmit={submit}>
        <div className="modal-body"><label className="field">名称<input value={label} onChange={(event) => setLabel(event.target.value)} autoFocus /></label></div>
        <div className="modal-actions">
          <button className="button button--quiet" type="button" onClick={onClose}>取消</button>
          <button className="button button--primary" type="submit" disabled={!label.trim()}>保存</button>
        </div>
      </form>
    </Modal>
  );
}

function EmptyWorkspace({ busy, onUpload, onFile }: {
  busy: boolean;
  onUpload: () => void;
  onFile: (file: File) => void;
}) {
  const [dragging, setDragging] = useState(false);
  function drop(event: DragEvent<HTMLElement>) {
    event.preventDefault();
    setDragging(false);
    const first = event.dataTransfer.files[0];
    if (first && !busy) onFile(first);
  }
  return (
    <main className="workspace workspace--empty" aria-label="平面图">
      <div className="workspace-heading">
        <div className="workspace-title"><Layers2 size={19} /><h1>平面图</h1></div>
      </div>
      <div
        className={`workspace-stage empty-stage ${dragging ? 'is-dragging' : ''}`}
        onDragOver={(event) => {
          if (!event.dataTransfer.types.includes('Files')) return;
          event.preventDefault();
          setDragging(true);
        }}
        onDragLeave={(event) => {
          if (!(event.relatedTarget instanceof Node) || !event.currentTarget.contains(event.relatedTarget)) setDragging(false);
        }}
        onDrop={drop}
      >
        <div className="empty-plan">
          <div className="empty-plan-icon" aria-hidden="true"><ScanLine size={38} strokeWidth={1.45} /></div>
          <h2>上传平面图</h2>
          <button className="button button--primary" disabled={busy} onClick={onUpload}>
            <Upload size={17} /> {busy ? '正在读取' : '选择图片'}
          </button>
        </div>
      </div>
    </main>
  );
}

export function App() {
  const { project, isLoading, storageError, canUndo, canRedo, commit, activate, undo, redo } = useProject();
  const [view, setView] = useState<PlanView>('layout');
  const [placingId, setPlacingId] = useState<string | null>(null);
  const [editingItem, setEditingItem] = useState<Furniture | null | undefined>(undefined);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [renaming, setRenaming] = useState(false);
  const [incoming, setIncoming] = useState<ImportedArchive | null>(null);
  const [fileBusy, setFileBusy] = useState(false);
  const [message, setMessage] = useState<{ text: string; error?: boolean } | null>(null);
  const [workspaceRevision, setWorkspaceRevision] = useState(0);
  const [libraryWidth, setLibraryWidth] = useState(loadLibraryWidth);
  const layoutRef = useRef<HTMLDivElement>(null);
  const libraryRef = useRef<HTMLElement>(null);
  const imageInput = useRef<HTMLInputElement>(null);
  const importInput = useRef<HTMLInputElement>(null);
  const filesMenu = useRef<HTMLDetailsElement>(null);
  const reading = useRef(false);
  const plan = project.floorplans.find(({ id }) => id === project.activeFloorplanId);
  const scale = plan && getFloorplanScaleCmPerPixel(plan);
  const usedFurnitureIds = new Set(plan?.placements.map(({ furnitureId }) => furnitureId));
  const deletingItem = project.furniture.find(({ id }) => id === deletingId);
  const affectedPlacements = deletingItem ? project.floorplans.reduce((count, { placements }) => (
    count + placements.filter(({ furnitureId }) => furnitureId === deletingItem.id).length
  ), 0) : 0;

  function announce(text: string, error = false) {
    setMessage({ text, error });
  }

  useEffect(() => {
    if (!message) return;
    const timer = window.setTimeout(() => setMessage(null), message.error ? 6500 : 3200);
    return () => window.clearTimeout(timer);
  }, [message]);

  function closeMenu() {
    if (filesMenu.current) filesMenu.current.open = false;
  }

  useEffect(() => {
    function outside(event: PointerEvent) {
      if (event.target instanceof Node && !filesMenu.current?.contains(event.target)) closeMenu();
    }
    document.addEventListener('pointerdown', outside);
    return () => document.removeEventListener('pointerdown', outside);
  }, []);

  function stepHistory(action: () => void) {
    setPlacingId(null);
    action();
  }

  useEffect(() => {
    const shortcuts = (event: KeyboardEvent) => {
      if (event.key === 'Escape') closeMenu();
      if ((!event.metaKey && !event.ctrlKey) || event.altKey || event.defaultPrevented ||
          document.querySelector('dialog[open]') ||
          (event.target instanceof HTMLElement && event.target.closest('input, select, textarea, [contenteditable]'))) return;
      const key = event.key.toLowerCase();
      if (key === 'z') {
        event.preventDefault();
        stepHistory(event.shiftKey ? redo : undo);
      } else if (key === 'y') {
        event.preventDefault();
        stepHistory(redo);
      }
    };
    window.addEventListener('keydown', shortcuts);
    return () => window.removeEventListener('keydown', shortcuts);
  });

  function updatePlan(transform: (value: Floorplan) => Floorplan) {
    if (!plan) return;
    const id = plan.id;
    commit((previous) => {
      const current = previous.floorplans.find((value) => value.id === id);
      if (!current) return previous;
      const next = transform(current);
      if (current === next) return previous;
      return { ...previous, floorplans: previous.floorplans.map((value) => value.id === id ? next : value) };
    });
  }

  function selectPlan(selected: Floorplan) {
    if (selected.id === plan?.id) return;
    activate(selected.id);
    setPlacingId(null);
    setView(getFloorplanScaleCmPerPixel(selected) ? 'layout' : 'calibration');
  }

  async function addFloorplan(file: File) {
    if (reading.current) return;
    reading.current = true;
    setFileBusy(true);
    try {
      const src = await readImageFile(file);
      const decoded = new Image();
      decoded.src = src;
      await decoded.decode();
      const width = decoded.naturalWidth;
      const height = decoded.naturalHeight;
      if (width < 1 || height < 1) throw new Error('Empty image');
      let outline: Floorplan['outline'] = [];
      try {
        outline = detectFloorplanOutline(decoded) ?? [];
      } catch {
        // A usable image can still be calibrated manually if detection fails.
      }
      const id = crypto.randomUUID();
      const next: Floorplan = {
        id, label: file.name.replace(/\.[^.]+$/, '').trim() || '平面图', image: { src, width, height }, outline,
        areaCalibration: null, lineCalibrations: [], scaleSource: null, placements: [], measurements: [],
      };
      commit((previous) => ({ ...previous, floorplans: [...previous.floorplans, next], activeFloorplanId: id }));
      setView('calibration');
      setPlacingId(null);
    } catch {
      announce('无法读取这张图片。请选择 PNG、JPEG、WebP、GIF、BMP 或 AVIF 图片。', true);
    } finally {
      reading.current = false;
      setFileBusy(false);
    }
  }

  function saveFurniture(item: Furniture) {
    commit((previous) => ({
      ...previous,
      furniture: previous.furniture.some(({ id }) => id === item.id)
        ? previous.furniture.map((value) => value.id === item.id ? item : value)
        : [...previous.furniture, item],
    }));
    setEditingItem(undefined);
  }

  function duplicateFurniture(item: Furniture) {
    const id = crypto.randomUUID();
    commit((previous) => {
      const labels = new Set(previous.furniture.map(({ label }) => label));
      const prefix = `${item.label} #`;
      let suffix = 1;
      while (labels.has(`${prefix}${suffix}`)) suffix += 1;
      const label = `${prefix}${suffix}`;
      return { ...previous, furniture: [...previous.furniture, { ...item, id, label }] };
    });
  }

  function deleteFurniture(id: string) {
    commit((previous) => removeFurniture(previous, id));
    setPlacingId((current) => current === id ? null : current);
    setDeletingId(null);
    announce('已删除家具，可撤销');
  }

  function startPlacement(id: string) {
    if (!scale || usedFurnitureIds.has(id)) return;
    setView('layout');
    setPlacingId(id);
    if (window.matchMedia('(max-width: 700px)').matches) {
      document.querySelector('.workspace')?.scrollIntoView({ block: 'start' });
    }
  }

  async function getArchive(file: File) {
    if (reading.current) return;
    reading.current = true;
    setFileBusy(true);
    try {
      setIncoming(await readImport(file));
    } catch (error) {
      const code = error instanceof ImportError ? error.code : 'invalid-file';
      const text = code === 'unsupported-version' ? '此文件版本暂不受支持。'
        : code === 'invalid-image' ? '文件中的平面图图片无法读取。'
          : '无法导入此文件。请选择 HomePlanner 导出的 JSON 文件。';
      announce(text, true);
    } finally {
      reading.current = false;
      setFileBusy(false);
    }
  }

  function applyImport(mode: ImportMode) {
    if (!incoming) return;
    const imported = incoming;
    // Use a stable prefix so replaying this history action yields identical IDs.
    const namespace = crypto.randomUUID();
    commit((previous) => {
      let index = 0;
      return mergeImport(previous, imported, mode, () => `${namespace}-${++index}`);
    });
    setIncoming(null);
    setPlacingId(null);
    setWorkspaceRevision((value) => value + 1);
    announce(imported.kind === 'project' ? '项目已导入' : '家具已导入');
  }

  const replacementRemovesPlacements = incoming?.kind === 'furniture' && (() => {
    const ids = new Set(incoming.furniture.map(({ id }) => id));
    return project.floorplans.some((floorplan) => floorplan.placements.some(({ furnitureId }) => !ids.has(furnitureId)));
  })();

  return (
    <div className="app">
      <header className="app-header">
        <div className="app-brand"><span className="brand-icon"><Layers2 size={22} strokeWidth={2.2} /></span><span>HomePlanner</span></div>
        <div className="app-actions">
          {storageError && <span className="storage-status" role="status">本地保存不可用</span>}
          <div className="history-actions" aria-label="编辑历史">
            <button className="icon-button" title="撤销" aria-label="撤销" disabled={!canUndo} onClick={() => stepHistory(undo)}><Undo2 size={18} /></button>
            <button className="icon-button" title="重做" aria-label="重做" disabled={!canRedo} onClick={() => stepHistory(redo)}><Redo2 size={18} /></button>
          </div>
          <details className="files-menu" ref={filesMenu}>
            <summary className="button"><FolderDown size={17} /> 项目文件 <ChevronDown size={13} /></summary>
            <div className="files-menu-items">
              <button disabled={isLoading || fileBusy} onClick={() => { closeMenu(); importInput.current?.click(); }}><FileUp size={16} /> 导入文件</button>
              <button disabled={isLoading || project.furniture.length === 0} onClick={() => { closeMenu(); downloadFurniture(project.furniture); }}><Download size={16} /> 导出家具</button>
              <button disabled={isLoading || project.furniture.length + project.floorplans.length === 0} onClick={() => { closeMenu(); downloadProject(project); }}><Download size={16} /> 导出完整项目</button>
            </div>
          </details>
        </div>
      </header>

      <div
        className={`app-content ${plan ? 'app-content--plan' : ''}`}
        ref={layoutRef}
        style={libraryWidth === null ? undefined : { '--library-preferred-width': `${libraryWidth}px` } as CSSProperties}
        aria-busy={isLoading}
      >
        <aside className="library" id={libraryPanelId} ref={libraryRef} aria-label="项目素材">
          <section className="library-section plan-library">
            <div className="library-heading">
              <h2>平面图</h2>
              <button className="icon-button" title="添加平面图" aria-label="添加平面图" disabled={isLoading || fileBusy}
                onClick={() => imageInput.current?.click()}><Plus size={19} /></button>
            </div>
            {project.floorplans.length ? (
              <ul className="plain-list plan-list">
                {project.floorplans.map((floorplan) => (
                  <li key={floorplan.id}>
                    <button className="plan-list-item" aria-current={floorplan.id === plan?.id ? 'page' : undefined} onClick={() => selectPlan(floorplan)}>
                      <FileImage size={17} /><span>{floorplan.label}</span>
                    </button>
                  </li>
                ))}
              </ul>
            ) : <span className="empty-inline">暂无平面图</span>}
          </section>
          <section className="library-section furniture-library">
            <div className="library-heading">
              <h2>家具</h2><Armchair size={19} className="library-heading-icon" />
            </div>
            <button className="button new-furniture" disabled={isLoading} onClick={() => setEditingItem(null)}><Plus size={17} /> 新建家具</button>
            {project.furniture.length > 0 && (
              <ul className="plain-list furniture-list">
                {project.furniture.map((item) => {
                  const { Icon, className } = shapes[item.shape];
                  const placed = usedFurnitureIds.has(item.id);
                  return (
                    <li key={item.id} className={placingId === item.id ? 'furniture-row is-placing' : 'furniture-row'}>
                      <button className="furniture-edit" title={`编辑 ${item.label}`} aria-label={`编辑 ${item.label}`} onClick={() => setEditingItem(item)}>
                        <span className={`furniture-icon ${className}`}><Icon size={17} /></span><span>{item.label}</span>
                      </button>
                      <div className="furniture-actions">
                        <button className="icon-button duplicate-button" title="复制家具" aria-label={`复制 ${item.label}`} onClick={() => duplicateFurniture(item)}><Copy size={15} /></button>
                        <button className="icon-button delete-button" title="删除家具" aria-label={`删除 ${item.label}`} onClick={() => setDeletingId(item.id)}><Trash2 size={15} aria-hidden="true" /></button>
                        {scale && (
                          <button className="icon-button place-button" title={placed ? '已摆放' : '摆放家具'} disabled={placed}
                            aria-label={placed ? `已摆放 ${item.label}` : `摆放 ${item.label}`}
                            onClick={() => startPlacement(item.id)}>{placed ? <Check size={16} /> : <Plus size={17} />}</button>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        </aside>
        <LibraryResizer
          layoutRef={layoutRef} libraryRef={libraryRef} hasFloorplan={!!plan}
          preferredWidth={libraryWidth} onWidthChange={setLibraryWidth}
        />

        {plan ? (
          <PlanWorkspace
            key={`${plan.id}-${workspaceRevision}`} plan={plan} furniture={project.furniture} view={view} placingId={placingId}
            onView={setView} onCancelPlacement={() => setPlacingId(null)} onUpdate={updatePlan} onRename={() => setRenaming(true)}
          />
        ) : <EmptyWorkspace busy={isLoading || fileBusy} onUpload={() => imageInput.current?.click()} onFile={addFloorplan} />}
      </div>

      <input ref={imageInput} type="file" accept={imageAccept} hidden aria-label="平面图图片" onChange={(event) => {
        const file = event.currentTarget.files?.[0];
        event.currentTarget.value = '';
        if (file) void addFloorplan(file);
      }} />
      <input ref={importInput} type="file" accept=".json,application/json" hidden aria-label="导入文件" onChange={(event) => {
        const file = event.currentTarget.files?.[0];
        event.currentTarget.value = '';
        if (file) void getArchive(file);
      }} />
      {editingItem !== undefined && (
        <FurnitureEditor item={editingItem} furniture={project.furniture} onClose={() => setEditingItem(undefined)} onSave={saveFurniture} />
      )}
      {deletingItem && (
        <Modal title="删除家具" onClose={() => setDeletingId(null)}>
          <div className="modal-body">
            <p className="delete-furniture-prompt">确定删除「{deletingItem.label}」吗？</p>
            {affectedPlacements > 0 && <p>此操作会同时移除各平面图中这件家具的 {affectedPlacements} 处摆放。</p>}
          </div>
          <div className="modal-actions">
            <button className="button button--quiet" type="button" autoFocus onClick={() => setDeletingId(null)}>取消</button>
            <button className="button button--danger" type="button" onClick={() => deleteFurniture(deletingItem.id)}>删除</button>
          </div>
        </Modal>
      )}
      {renaming && plan && (
        <RenamePlan plan={plan} onClose={() => setRenaming(false)} onSave={(label) => {
          updatePlan((current) => current.label === label ? current : { ...current, label });
          setRenaming(false);
        }} />
      )}
      {incoming && (
        <Modal title={incoming.kind === 'project' ? '导入完整项目' : '导入家具'} onClose={() => setIncoming(null)}>
          {replacementRemovesPlacements && <div className="modal-body">替换后，找不到对应家具的摆放会被移除。</div>}
          <div className="modal-actions">
            <button className="button button--quiet" type="button" onClick={() => setIncoming(null)}>取消</button>
            <button className="button" type="button" onClick={() => applyImport('replace')}>{incoming.kind === 'project' ? '替换项目' : '替换家具'}</button>
            <button className="button button--primary" type="button" onClick={() => applyImport('append')}>追加</button>
          </div>
        </Modal>
      )}
      {message && <div className={message.error ? 'toast toast--error' : 'toast'} role={message.error ? 'alert' : 'status'}>{message.text}</div>}
    </div>
  );
}
