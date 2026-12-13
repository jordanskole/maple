import { Flex, Menu } from "@chakra-ui/react";
import { REACTION_EMOJI, type ReactRequest } from "@maple/schema";
import { IconMoodPlus } from "@tabler/icons-react";
import MessageMenu from "./MessageMenu";

export default function ReactionPicker({ onPick }: { onPick: (emoji: ReactRequest["emoji"]) => void }) {
  return (
    <MessageMenu label="Add a reaction" icon={<IconMoodPlus />} values={REACTION_EMOJI} minW="0">
      <Flex>
        {REACTION_EMOJI.map((emoji) => (
          <Menu.Item key={emoji} value={emoji} onSelect={() => onPick(emoji)} fontSize="xl" boxSize="11" justifyContent="center">
            {emoji}
          </Menu.Item>
        ))}
      </Flex>
    </MessageMenu>
  );
}
