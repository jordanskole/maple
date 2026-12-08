import { Box, Stack, Text } from "@chakra-ui/react";
import { Handle, Position } from "@xyflow/react";
import { LuPlus } from "react-icons/lu";

export default function AddActionNode() {
  return (
    <Box borderWidth="1px" borderStyle="dashed" rounded="md" px="4" py="2" w="60" cursor="pointer" color="fg.muted">
      <Handle type="target" position={Position.Top} />
      <Stack direction="row" gap="2" align="center" justify="center">
        <LuPlus />
        <Text>Add action</Text>
      </Stack>
    </Box>
  );
}
