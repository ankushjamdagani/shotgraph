import type { Meta, StoryObj } from '@storybook/react-vite';
import { ReactFlow, ReactFlowProvider, type NodeProps, type Node } from '@xyflow/react';
import { GraphNodePorts } from './GraphNodePorts';
import { GraphNodeCard } from './GraphNodeCard';
import { getDefaultPortsForType } from '../../../utils/graphTopology';
import { AssetGroupFrame } from '../frames/AssetGroupFrame';

const cases = [
  ['Idea','ideation'],['Mood','taste'],['Story','story'],['Script','script'],
  ['Scene','scene'],['Storyboard','storyboard'],['Shot','shot'],['Previs','previs'],
  ['Video Take','gen.video_take'],['Motion Take','source.motion'],['Motion','editor.motion'],['Video','editor.video'],
  ['Assets','asset.item'],['Voice','gen.voice'],['Sound','source.audio'],['VFX','vfx'],['Titles','assembly.text'],
];
type PortNode = Node<{title:string;kind:string},'ports'>;
function PortCard({data}:NodeProps<PortNode>){
  const {inputPorts,outputPorts}=getDefaultPortsForType(data.kind);
  const ports=[...Object.values(inputPorts),...Object.values(outputPorts)].map(port=>({...port,connectable:true}));
  return (
    <div className="relative">
      <GraphNodeCard
        stage={data.kind}
        title={data.title}
        versionLabel="Variant A"
        ports={<GraphNodePorts ports={ports}/>}
      >
        <p className="text-[11px] text-text-muted">Drag + to connect</p>
      </GraphNodeCard>
    </div>
  );
}
const nodeTypes={ports:PortCard,assets:AssetGroupFrame};
function Examples(){
 const nodes:Node[]=[...cases.map(([title,kind],index)=>({id:kind,type:'ports',position:{x:(index%4)*310,y:Math.floor(index/4)*160},data:{title,kind}})),{id:'group',type:'assets',position:{x:310,y:680},data:{title:'Asset group',assetCount:4}}];
 return <div className="h-[960px] bg-app"><ReactFlowProvider><ReactFlow nodes={nodes} nodeTypes={nodeTypes} defaultViewport={{x:40,y:40,zoom:.9}} minZoom={.4} nodesDraggable={false}/></ReactFlowProvider></div>;
}
const meta={title:'Graph/Output connection points',component:Examples,parameters:{layout:'fullscreen'}} satisfies Meta<typeof Examples>;
export default meta;
type Story=StoryObj<typeof meta>;
export const FilmLab:Story={globals:{theme:'dark'}};
export const Paper:Story={globals:{theme:'light'}};
