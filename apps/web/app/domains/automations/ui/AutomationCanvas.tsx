import { Background, ReactFlow, type Edge, type Node, type NodeMouseHandler } from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import { useMemo } from "react";
import { useColorMode } from "~/lib/useColorMode";
import {
  describeParams,
  describeProblem,
  describeTrigger,
  labelOf,
  type AutomationDraft,
  type CardId,
  type DraftStep,
  type SettingsProblem,
} from "@maple/automations";
import { useRoomName } from "../hooks/useRoomName";
import ActionNode from "./ActionNode";
import AddActionNode from "./AddActionNode";
import type { StepCardData } from "./StepCard";
import TriggerNode from "./TriggerNode";

const nodeTypes = { trigger: TriggerNode, action: ActionNode, addAction: AddActionNode };

const ROW_HEIGHT = 140;

function cardData(card: CardId, step: DraftStep, [problem]: SettingsProblem[], roomName: (id: string) => string | undefined): StepCardData {
  const { type, values } = step;
  const title = labelOf(card === "trigger" ? "event" : "action", type);
  const summary = card === "trigger" ? describeTrigger({ ...values, eventType: type }) : describeParams({ ...values, type }, roomName);
  return { title, summary: summary === title ? null : summary, problem: problem ? describeProblem(card, step, problem) : null };
}

export default function AutomationCanvas({
  draft: { trigger, actions, problemsOf },
  onOpen,
  onAddAction,
}: {
  draft: AutomationDraft;
  onOpen: (card: CardId) => void;
  onAddAction: () => void;
}) {
  const { colorMode } = useColorMode();
  const roomName = useRoomName();

  const { nodes, edges } = useMemo(() => {
    const nodes: Node[] = [
      {
        id: "trigger",
        type: "trigger",
        position: { x: 0, y: 0 },
        data: trigger ? cardData("trigger", trigger, problemsOf("trigger"), roomName) : { title: "Choose a trigger", summary: null, problem: null },
      },
      ...actions.map((step, index) => ({
        id: `action-${index}`,
        type: "action",
        position: { x: 0, y: (index + 1) * ROW_HEIGHT },
        data: { ...cardData(index, step, problemsOf(index), roomName), name: step.name },
      })),
      { id: "add-action", type: "addAction", position: { x: 0, y: (actions.length + 1) * ROW_HEIGHT }, data: {} },
    ];
    const edges: Edge[] = nodes.slice(1).map((node, index) => ({
      id: `edge-${index}`,
      source: nodes[index]!.id,
      target: node.id,
    }));
    return { nodes, edges };
  }, [trigger, actions, problemsOf, roomName]);

  const onNodeClick: NodeMouseHandler = (_event, node) => {
    if (node.type === "trigger") onOpen("trigger");
    if (node.type === "action") onOpen(Number(node.id.replace("action-", "")));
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
      // Each card is a button, which takes the focus itself.
      nodesFocusable={false}
      forceColorMode={colorMode}
      fitView
      fitViewOptions={{ maxZoom: 1 }}
      proOptions={{ hideAttribution: true }}
    >
      <Background />
    </ReactFlow>
  );
}
