import { Box, Text } from "@chakra-ui/react";
import { Handle, Position, type NodeProps } from "@xyflow/react";

export type TriggerNodeData = { eventType: string | null };

export default function TriggerNode({ data }: NodeProps & { data: TriggerNodeData }) {
  return (
    <Box borderWidth="1px" borderColor="border.emphasized" rounded="md" bg="bg.panel" px="4" py="3" w="60" cursor="pointer">
      <Text fontSize="xs" color="fg.muted">
        When
      </Text>
      <Text fontWeight="medium">{data.eventType ?? "Choose a trigger"}</Text>
      <Handle type="source" position={Position.Bottom} />
    </Box>
  );
}
