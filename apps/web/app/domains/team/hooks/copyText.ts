/**
 * Copy `text`, which `element` shows. The Clipboard API only exists on https and localhost, so a plain-http page uses
 * the older copy command. Returns false when neither works, leaving the text selected for the person to copy.
 */
export async function copyText(text: string, element: HTMLElement): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    // No Clipboard API here, or the browser refused it.
  }

  window.getSelection()?.selectAllChildren(element);
  const asPlainText = (event: ClipboardEvent) => {
    event.clipboardData?.setData("text/plain", text);
    event.preventDefault();
  };
  document.addEventListener("copy", asPlainText);
  try {
    return document.execCommand("copy");
  } catch {
    return false;
  } finally {
    document.removeEventListener("copy", asPlainText);
  }
}
