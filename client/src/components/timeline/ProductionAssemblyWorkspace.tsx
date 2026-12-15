import { ActiveTimelineContext } from './activeTimeline';
import { InspectorHostContext } from '../canvas/inspectorHost';
import { createPortal } from 'react-dom';
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { FilmProject } from '../../types';
import type { TimelineRequest } from '../canvas/workingCuts';
import { MotionWorkspace } from './MotionWorkspace';
import { TimelineEditorWorkspace } from './TimelineEditorWorkspace';
export function ProductionAssemblyWorkspace(props: {
    project: FilmProject;
    children: ReactNode;
    onUpdateProject: (p: FilmProject) => void;
    onSelectNode: (id: string) => void;
    selectedNodeId: string | null;
    timelineRequest?: TimelineRequest;
    onInspectSource?: (id: string, beatId?: string) => void;
    safeAreas?: boolean;
    onToggleSafeAreas?: () => void;
    onOpenDaVinciExport?: () => void;
}) {
    const [host] = useState(() => { const element = document.createElement('div'); element.className = 'relative flex min-h-0 min-w-0 flex-1 size-full'; return element; });
    const [motionId, setMotionId] = useState<string>();
    const [inspectorHost, setInspectorHost] = useState<HTMLElement | null>(null);
    const inspectorSlot = useMemo(() => ({ host: inspectorHost, setHost: setInspectorHost }), [inspectorHost]);
    useEffect(() => {
        const id = props.selectedNodeId ?? '';
        if (props.project.timelines[id]?.kind === 'motion') setMotionId(id);
        else if (props.project.timelines[id]?.kind === 'video') setMotionId(undefined);
    }, [props.selectedNodeId, props.project.timelines]);
    const editorId = motionId && props.project.timelines[motionId] ? motionId : props.project.activeWorkingCutId;
    const selected = props.project.nodes[props.selectedNodeId ?? ''], graph = <EditorGraphSlot host={host}/>;
    return <InspectorHostContext.Provider value={inspectorSlot}><div className="flex min-h-0 min-w-0 flex-1"><div className="flex min-h-0 min-w-0 flex-1 flex-col">{createPortal(<ActiveTimelineContext.Provider value={editorId}>{props.children}</ActiveTimelineContext.Provider>, host)}{selected?.type === 'source.motion' ? <MotionWorkspace key={selected.id} project={props.project} node={selected} onUpdateProject={props.onUpdateProject} onSelectNode={props.onSelectNode} returnToEditor={editorId ? () => props.onSelectNode(editorId) : undefined}>{graph}</MotionWorkspace> : <TimelineEditorWorkspace key={editorId ?? 'empty'} project={props.project} node={props.project.nodes[editorId ?? '']} onUpdateProject={props.onUpdateProject} onSelectNode={props.onSelectNode} selectedNodeId={props.selectedNodeId} request={props.timelineRequest} onInspectSource={props.onInspectSource} safeAreas={props.safeAreas} onToggleSafeAreas={props.onToggleSafeAreas} onOpenDaVinciExport={props.onOpenDaVinciExport}>{graph}</TimelineEditorWorkspace>}</div>{/* Stable across workspace switches so a pinned inspector never remounts. */}<div ref={setInspectorHost} className="flex min-h-0 shrink-0"/></div></InspectorHostContext.Provider>;
}
function EditorGraphSlot({ host }: {
    host: HTMLDivElement;
}) { const slot = useRef<HTMLDivElement>(null); useLayoutEffect(() => { slot.current?.appendChild(host); return () => host.remove(); }, [host]); return <div ref={slot} className="relative flex size-full min-h-0 min-w-0 flex-1"/>; }
