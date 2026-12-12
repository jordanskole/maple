import { Handle, Position, type NodeProps } from "@xyflow/react";
import StepCard, { type StepCardData } from "./StepCard";

export default function TriggerNode({ data }: NodeProps & { data: StepCardData }) {
  return (
    <>
      <StepCard label="When" data={data} />
      <Handle type="source" position={Position.Bottom} />
    </>
  );
}
