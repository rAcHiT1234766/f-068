import { useRef, useState, useLayoutEffect } from "react";

export function useCartDialog(stopSpeaking: () => void) {
  const sheet = useRef<HTMLDialogElement>(null);
  const [cartOpen, setCartOpen] = useState(false);
  function close() {
    sheet.current?.close();
    setCartOpen(false);
  }
  function openCart() {
    stopSpeaking();
    setCartOpen(true);
  }
  // A closing dialog can still be painted. Restore interaction before the
  // browser chooses the initial focus target on each new opening.
  useLayoutEffect(() => {
    if (cartOpen) sheet.current?.showModal();
  }, [cartOpen]);
  return { sheet, cartOpen, close, openCart, setCartOpen };
}
export type CartDialogState = ReturnType<typeof useCartDialog>;
