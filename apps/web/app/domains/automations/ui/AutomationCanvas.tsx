import { Background, ReactFlow, type Edge, type Node, type NodeMouseHandler } from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import { useMemo } from "react";
import { useColorMode } from "~/lib/useColorMode";
import { describeParams, describeTrigger, labelOf } from "../hooks/describe";
import { settingsFields } from "../hooks/settingsFields";
import { problemsOf, schemaFor, type CardId, type DraftStep } from "../hooks/useAutomationDraft";
import ActionNode from "./ActionNode";
import AddActionNode from "./AddActionNode";
import type { StepCardData } from "./StepCard";
import TriggerNode from "./TriggerNode";

const nodeTypes = { trigger: TriggerNode, action: ActionNode, addAction: AddActionNode };

const ROW_HEIGHT = 140;

/** `Place: Enter a place`, for the first setting that is wrong. */
function problemOf(card: CardId, step: DraftStep): string | null {
  const [first] = Object.entries(problemsOf(card, step));
  if (!first) return null;
  const [name, message] = first;
  const title = settingsFields(schemaFor(card, step.type)!).find((field) => field.name === name)?.title ?? name;
  return `${title}: ${message}`;
}

function cardData(card: CardId, step: DraftStep): StepCardData {
  const { type, values } = step;
  const title = labelOf(card === "trigger" ? "event" : "action", type);
  const summary = card === "trigger" ? describeTrigger({ ...values, eventType: type }) : describeParams({ ...values, type });
  return { title, summary: summary === title ? null : summary, problem: problemOf(card, step) };
}

export default function AutomationCanvas({
  trigger,
  actions,
  onOpen,
  onAddAction,
}: {
  trigger: DraftStep | null;
  actions: DraftStep[];
  onOpen: (card: CardId) => void;
  onAddAction: () => void;
}) {
  const { colorMode } = useColorMode();

  const { nodes, edges } = useMemo(() => {
    const nodes: Node[] = [
      {
        id: "trigger",
        type: "trigger",
        position: { x: 0, y: 0 },
        data: trigger ? cardData("trigger", trigger) : { title: "Choose a trigger", summary: null, problem: null },
      },
      ...actions.map((step, index) => ({
        id: `action-${index}`,
        type: "action",
        position: { x: 0, y: (index + 1) * ROW_HEIGHT },
        data: cardData(index, step),
      })),
      { id: "add-action", type: "addAction", position: { x: 0, y: (actions.length + 1) * ROW_HEIGHT }, data: {} },
    ];
    const edges: Edge[] = nodes.slice(1).map((node, index) => ({
      id: `edge-${index}`,
      source: nodes[index]!.id,
      target: node.id,
    }));
    return { nodes, edges };
  }, [trigger, actions]);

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
