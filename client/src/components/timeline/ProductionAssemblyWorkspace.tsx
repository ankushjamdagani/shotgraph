import { ActiveTimelineContext } from './activeTimeline';
import { createPortal } from 'react-dom';
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import type { FilmProject, WorkspaceFocusMode } from '../../types';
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
    safeAreas?: boolean;
    workspaceFocus?: WorkspaceFocusMode;
    onOpenDaVinciExport?: () => void;
}) {
    const [host] = useState(() => { const element = document.createElement('div'); element.className = 'relative flex min-h-0 min-w-0 flex-1 size-full'; return element; });
    const [editorId, setEditorId] = useState<string | undefined>(() => props.project.timelines[props.selectedNodeId ?? ''] ? (props.selectedNodeId ?? undefined) : props.project.timelines[props.project.activeSinkNodeId ?? ''] ? props.project.activeSinkNodeId : props.project.activeWorkingCutId);
    useEffect(() => { if (props.project.timelines[props.selectedNodeId ?? ''])
        setEditorId(props.selectedNodeId!);
    else if (!editorId || !props.project.timelines[editorId])
        setEditorId(props.project.activeWorkingCutId); }, [props.selectedNodeId, props.project.activeWorkingCutId, props.project.timelines, editorId]);
    const selected = props.project.nodes[props.selectedNodeId ?? ''], graph = <EditorGraphSlot host={host}/>;
    return <>{createPortal(<ActiveTimelineContext.Provider value={editorId}>{props.children}</ActiveTimelineContext.Provider>, host)}{selected?.type === 'source.motion' ? <MotionWorkspace key={selected.id} project={props.project} node={selected} onUpdateProject={props.onUpdateProject} onSelectNode={props.onSelectNode} returnToEditor={editorId ? () => props.onSelectNode(editorId) : undefined}>{graph}</MotionWorkspace> : <TimelineEditorWorkspace key={editorId ?? 'empty'} project={props.project} node={props.project.nodes[editorId ?? '']} onUpdateProject={props.onUpdateProject} onSelectNode={props.onSelectNode} selectedNodeId={props.selectedNodeId} request={props.timelineRequest} safeAreas={props.safeAreas} workspaceFocus={props.workspaceFocus} onOpenDaVinciExport={props.onOpenDaVinciExport}>{graph}</TimelineEditorWorkspace>}</>;
}
function EditorGraphSlot({ host }: {
    host: HTMLDivElement;
}) { const slot = useRef<HTMLDivElement>(null); useLayoutEffect(() => { slot.current?.appendChild(host); return () => host.remove(); }, [host]); return <div ref={slot} className="relative flex size-full min-h-0 min-w-0 flex-1"/>; }
