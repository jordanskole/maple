import { IconButton, Menu, Portal, type MenuContentProps } from "@chakra-ui/react";
import { useId, useState, type KeyboardEvent, type MouseEvent } from "react";

/**
 * An icon button that opens a menu. There is one or two on every message, and a menu costs far more than a button, so
 * it exists only while it is open. `values` are its items', in order: a keyboard starts on one of them.
 */
export default function MessageMenu({
  label,
  icon,
  values,
  children,
  ...content
}: { label: string; icon: React.ReactNode; values: readonly string[] } & Omit<MenuContentProps, "children"> & { children: React.ReactNode }) {
  const id = useId();
  const [openOn, setOpenOn] = useState<{ value: string | undefined } | null>(null);
  const isOpen = openOn !== null;
  // The menu finds its button by this id: to sit beside it, to be named by it, and to give the focus back.
  const ids = { trigger: `${id}trigger`, content: `${id}content` };

  function onClick(event: MouseEvent<HTMLButtonElement>) {
    if (!isOpen) return setOpenOn({ value: event.detail === 0 ? values[0] : undefined });
    setOpenOn(null);
    event.currentTarget.focus({ preventScroll: true });
  }

  function onKeyDown(event: KeyboardEvent) {
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
    event.preventDefault();
    setOpenOn({ value: event.key === "ArrowDown" ? values[0] : values.at(-1) });
  }

  return (
    <>
      <IconButton
        id={ids.trigger}
        variant="ghost"
        size={{ base: "sm", md: "xs" }}
        color="inherit"
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={isOpen}
        aria-controls={isOpen ? ids.content : undefined}
        data-state={isOpen ? "open" : "closed"}
        onClick={onClick}
        onKeyDown={onKeyDown}
      >
        {icon}
      </IconButton>
      {isOpen && (
        <Menu.Root defaultOpen ids={ids} defaultHighlightedValue={openOn.value} onOpenChange={({ open }) => !open && setOpenOn(null)}>
          <Portal>
            <Menu.Positioner>
              <Menu.Content {...content}>{children}</Menu.Content>
            </Menu.Positioner>
          </Portal>
        </Menu.Root>
      )}
    </>
  );
}
