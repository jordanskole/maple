import { Background, ReactFlow, type Edge, type Node, type NodeMouseHandler } from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import { useMemo } from "react";
import { useColorMode } from "~/lib/useColorMode";
import type { DraftAction } from "../hooks/useAutomationDraft";
import ActionNode from "./ActionNode";
import AddActionNode from "./AddActionNode";
import TriggerNode from "./TriggerNode";

const nodeTypes = { trigger: TriggerNode, action: ActionNode, addAction: AddActionNode };

const ROW_HEIGHT = 120;

export default function AutomationCanvas({
  triggerEventType,
  actions,
  onPickTrigger,
  onAddAction,
}: {
  triggerEventType: string | null;
  actions: DraftAction[];
  onPickTrigger: () => void;
  onAddAction: () => void;
}) {
  const { colorMode } = useColorMode();

  const { nodes, edges } = useMemo(() => {
    const nodes: Node[] = [
      { id: "trigger", type: "trigger", position: { x: 0, y: 0 }, data: { eventType: triggerEventType } },
      ...actions.map((entry, index) => ({
        id: `action-${index}`,
        type: "action",
        position: { x: 0, y: (index + 1) * ROW_HEIGHT },
        data: { actionType: entry.action.type },
      })),
      { id: "add-action", type: "addAction", position: { x: 0, y: (actions.length + 1) * ROW_HEIGHT }, data: {} },
    ];
    const edges: Edge[] = nodes.slice(1).map((node, index) => ({
      id: `edge-${index}`,
      source: nodes[index]!.id,
      target: node.id,
    }));
    return { nodes, edges };
  }, [triggerEventType, actions]);

  const onNodeClick: NodeMouseHandler = (_event, node) => {
    if (node.type === "trigger") onPickTrigger();
    if (node.type === "addAction") onAddAction();
  };

  return (
    <ReactFlow
      nodes={nodes}
      edges={edges}
      nodeTypes={nodeTypes}
      onNodeClick={onNodeClick}
      nodesDraggable={false}
      nodesConnectable={false}
      forceColorMode={colorMode}
      fitView
      fitViewOptions={{ maxZoom: 1 }}
      proOptions={{ hideAttribution: true }}
    >
      <Background />
    </ReactFlow>
  );
}
