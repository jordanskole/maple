import { Box, Text } from "@chakra-ui/react";
import { Handle, Position, type NodeProps } from "@xyflow/react";

export type ActionNodeData = { actionType: string };

export default function ActionNode({ data }: NodeProps & { data: ActionNodeData }) {
  return (
    <Box borderWidth="1px" rounded="md" bg="bg.panel" px="4" py="3" w="60">
      <Handle type="target" position={Position.Top} />
      <Text fontSize="xs" color="fg.muted">
        Then
      </Text>
      <Text fontWeight="medium">{data.actionType}</Text>
      <Handle type="source" position={Position.Bottom} />
    </Box>
  );
}
