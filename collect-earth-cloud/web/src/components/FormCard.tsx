import Paper from "@mui/material/Paper";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import type { FormEvent, KeyboardEvent, ReactNode } from "react";
import { WEBSITE_HEADING } from "./HeroPanel";

/**
 * A titled card holding a form (log in, setup, password…). Its title is the page's h1 when the card
 * is the page; level 2 when the card sits under a page heading of its own (the account page).
 */
export function FormCard({
  title,
  intro,
  onSubmit,
  children,
  level = 1,
  plain = false,
}: {
  title: string;
  level?: 1 | 2;
  /** without its card, inside one of its own (HeroPanel), with the website's headings */
  plain?: boolean;
  intro?: ReactNode;
  onSubmit: () => void;
  children: ReactNode;
}) {
  const submit = (event: FormEvent) => {
    event.preventDefault();
    onSubmit();
    focusFirstInvalid(event.currentTarget);
  };
  const form = (
    <Stack component="form" spacing={2.5} onSubmit={submit} noValidate>
      <Typography variant={level === 1 ? "h1" : "h2"} sx={plain ? WEBSITE_HEADING : undefined}>
        {title}
      </Typography>
      {intro && <Typography color="text.secondary">{intro}</Typography>}
      {children}
    </Stack>
  );
  return plain ? form : <Paper variant="outlined" sx={{ p: { xs: 2.5, sm: 4 } }}>{form}</Paper>;
}

/**
 * After a submit, the first field the form's own checks marked wrong gets the focus, once React has drawn them:
 * a screen reader then reads that field and its message, where nothing was said before.
 */
export function focusFirstInvalid(form: Element) {
  window.setTimeout(() => form.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus(), 0);
}

/** Enter pressed to send, not the Enter that ends a word in an input method (Chinese, Japanese…; keyCode 229 in Safari) */
export function enterPressed(e: KeyboardEvent) {
  return e.key === "Enter" && !e.nativeEvent.isComposing && e.keyCode !== 229;
}
