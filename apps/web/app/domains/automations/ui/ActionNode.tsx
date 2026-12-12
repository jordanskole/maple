import { Handle, Position, type NodeProps } from "@xyflow/react";
import StepCard, { type StepCardData } from "./StepCard";

export default function ActionNode({ data }: NodeProps & { data: StepCardData }) {
  return (
    <>
      <Handle type="target" position={Position.Top} />
      <StepCard label="Then" data={data} />
      <Handle type="source" position={Position.Bottom} />
    </>
  );
}
