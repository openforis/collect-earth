import Button from "@mui/material/Button";
import Stack from "@mui/material/Stack";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";
import Check from "@mui/icons-material/Check";
import ContentCopy from "@mui/icons-material/ContentCopy";
import { useRef, useState } from "react";
import { useT } from "../i18n";

async function copyText(text: string, input: HTMLInputElement | null): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    // Older browsers, or a page without clipboard permission: select and copy.
    if (!input) return false;
    input.select();
    try {
      return document.execCommand("copy");
    } catch {
      return false;
    }
  }
}

/** A read-only link with a big copy button. */
export function CopyField({ value, label }: { value: string; label: string }) {
  const t = useT();
  const input = useRef<HTMLInputElement>(null);
  const [said, setSaid] = useState<"copied" | "failed" | null>(null);
  const copy = async () => {
    if (await copyText(value, input.current)) {
      setSaid("copied");
      window.setTimeout(() => setSaid((s) => (s === "copied" ? null : s)), 2500);
    } else {
      // Selected, so the person can copy it themselves
      input.current?.focus();
      input.current?.select();
      setSaid("failed");
    }
  };
  const copied = said === "copied";
  return (
    <Stack direction={{ xs: "column", sm: "row" }} spacing={1} sx={{ alignItems: { sm: "center" } }}>
      <TextField
        label={label}
        value={value}
        inputRef={input}
        onFocus={(e) => e.target.select()}
        slotProps={{ htmlInput: { readOnly: true, spellCheck: false, style: { fontFamily: "monospace" } } }}
      />
      <Button
        variant="contained"
        onClick={copy}
        startIcon={copied ? <Check /> : <ContentCopy />}
        sx={{ flexShrink: 0, minWidth: 150, py: 1.5 }}
      >
        {t("common.copyLink")}
      </Button>
      {/* Beside the button, not in it: its name stays the same, and the change is said once */}
      <Typography role="status" variant="body2" color={said === "failed" ? "error" : "success.main"}>
        {said === "copied" ? t("common.copied") : said === "failed" ? t("common.copyFailed") : ""}
      </Typography>
    </Stack>
  );
}
