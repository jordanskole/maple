import { IconButton } from "@chakra-ui/react";
import { ThemeProvider } from "next-themes";
import { LuMoon, LuSun } from "react-icons/lu";
import { useColorMode } from "./useColorMode";

export function ColorModeProvider({ children }: { children: React.ReactNode }) {
  return (
    <ThemeProvider attribute="class" disableTransitionOnChange>
      {children}
    </ThemeProvider>
  );
}

export function ColorModeButton() {
  const { colorMode, toggleColorMode } = useColorMode();
  return (
    <IconButton aria-label="Toggle color mode" variant="ghost" size="sm" onClick={toggleColorMode}>
      {colorMode === "dark" ? <LuSun /> : <LuMoon />}
    </IconButton>
  );
}
