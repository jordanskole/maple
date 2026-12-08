import { useTheme } from "next-themes";

export function useColorMode(): { colorMode: "light" | "dark"; toggleColorMode: () => void } {
  const { resolvedTheme, setTheme } = useTheme();
  const colorMode = resolvedTheme === "dark" ? "dark" : "light";
  return {
    colorMode,
    toggleColorMode: () => setTheme(colorMode === "dark" ? "light" : "dark"),
  };
}
