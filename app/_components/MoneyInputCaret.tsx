"use client";

import { useEffect } from "react";

/**
 * Tutar alanları değeri "1.250.000 ₺" diye tutar: "₺" değerin bir parçasıdır.
 * İmleç "₺"nin arkasında kalınca Geri tuşu yalnızca "₺"yi siler, biçimlendirme
 * onu hemen geri ekler ve tuş çalışmıyormuş gibi görünür. Değeri " ₺" ile biten
 * her <input> için bu dinleyiciler:
 *  - Geri / Sil tuşunu nokta ve "₺" üzerinden atlatıp en yakın rakama uygular,
 *  - biçimlendirmeden sonra imleci aynı rakamın yanına geri koyar,
 *  - tıklayınca ya da ok tuşlarıyla imleci rakamların sonundan ileri bırakmaz.
 * Alanların kendisine dokunmadan bütün tutar alanlarında çalışır.
 */

const SUFFIX = "\u00a0₺";

function isDigit(ch: string | undefined): boolean {
  return ch !== undefined && ch >= "0" && ch <= "9";
}

function moneyInput(target: EventTarget | null): HTMLInputElement | null {
  return target instanceof HTMLInputElement && target.value.endsWith(SUFFIX) ? target : null;
}

function digitsEnd(value: string): number {
  return value.length - SUFFIX.length;
}

function digitsBefore(value: string, pos: number): number {
  let count = 0;
  for (let i = 0; i < pos && i < value.length; i++) if (isDigit(value[i])) count++;
  return count;
}

/** Index right after the `count`-th digit, never past the digits. */
function caretAfterDigits(value: string, count: number): number {
  const end = digitsEnd(value);
  if (count <= 0) return 0;
  let seen = 0;
  for (let i = 0; i < end; i++) {
    if (isDigit(value[i]) && ++seen === count) return i + 1;
  }
  return end;
}

function collapsedCaret(input: HTMLInputElement): number | null {
  const { selectionStart, selectionEnd } = input;
  if (selectionStart === null || selectionStart !== selectionEnd) return null;
  return selectionStart;
}

function clampCaret(input: HTMLInputElement) {
  const pos = collapsedCaret(input);
  const end = digitsEnd(input.value);
  if (pos !== null && pos > end) input.setSelectionRange(end, end);
}

export default function MoneyInputCaret() {
  useEffect(() => {
    // Moving the caret during keydown makes the browser delete at the new spot.
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "Backspace" && e.key !== "Delete") return;
      const input = moneyInput(e.target);
      if (!input) return;
      const start = collapsedCaret(input);
      if (start === null) return;
      const value = input.value;
      let pos = start;
      if (e.key === "Backspace") {
        while (pos > 0 && !isDigit(value[pos - 1])) pos--;
        if (pos === 0) return;
      } else {
        while (pos < value.length && !isDigit(value[pos])) pos++;
        if (pos === value.length) return;
      }
      if (pos !== start) input.setSelectionRange(pos, pos);
    };

    // Capture runs before React's onChange reformats the value, so the caret
    // still sits in the typed text. Put it back next to the same digit once the
    // formatted value is in the DOM.
    const onInput = (e: Event) => {
      const input = e.target;
      if (!(input instanceof HTMLInputElement)) return;
      const pos = input.selectionStart;
      if (pos === null) return;
      const before = digitsBefore(input.value, pos);
      requestAnimationFrame(() => {
        if (document.activeElement !== input || !input.value.endsWith(SUFFIX)) return;
        const next = caretAfterDigits(input.value, before);
        input.setSelectionRange(next, next);
      });
    };

    const onCaretMove = (e: Event) => {
      const input = moneyInput(e.target);
      if (input) clampCaret(input);
    };

    // A click places the caret only after focus, so wait a frame.
    const onFocusIn = (e: FocusEvent) => {
      const input = moneyInput(e.target);
      if (input) requestAnimationFrame(() => clampCaret(input));
    };

    document.addEventListener("keydown", onKeyDown, true);
    document.addEventListener("input", onInput, true);
    document.addEventListener("keyup", onCaretMove, true);
    document.addEventListener("mouseup", onCaretMove, true);
    document.addEventListener("focusin", onFocusIn, true);
    return () => {
      document.removeEventListener("keydown", onKeyDown, true);
      document.removeEventListener("input", onInput, true);
      document.removeEventListener("keyup", onCaretMove, true);
      document.removeEventListener("mouseup", onCaretMove, true);
      document.removeEventListener("focusin", onFocusIn, true);
    };
  }, []);

  return null;
}
