import "./ConfirmAction.css";

type ConfirmOptions = {
  title: string;
  confirmLabel: string;
  tone?: "danger" | "primary";
};

let isOpen = false;

/** Hộp thoại xác nhận dùng chung. Hủy hoặc Escape không thực hiện thao tác. */
export function confirmAction(message: string, options: ConfirmOptions): Promise<boolean> {
  if (isOpen) return Promise.resolve(false);
  isOpen = true;

  return new Promise<boolean>((resolve) => {
    const previousFocus = document.activeElement;
    const dialog = document.createElement("dialog");
    dialog.className = "kd-confirm";
    dialog.setAttribute("aria-labelledby", "kd-confirm-title");
    dialog.setAttribute("aria-describedby", "kd-confirm-message");
    const panel = document.createElement("div");
    panel.className = "kd-confirm__panel";

    const heading = document.createElement("div");
    heading.className = "kd-confirm__heading";
    const symbol = document.createElement("span");
    symbol.className = `kd-confirm__symbol${options.tone === "danger" ? " kd-confirm__symbol--danger" : ""}`;
    symbol.setAttribute("aria-hidden", "true");
    symbol.textContent = options.tone === "danger" ? "!" : "?";
    const title = document.createElement("h2");
    title.id = "kd-confirm-title";
    title.textContent = options.title;
    heading.append(symbol, title);

    const description = document.createElement("p");
    description.id = "kd-confirm-message";
    description.className = "kd-confirm__message";
    description.textContent = message;

    const actions = document.createElement("div");
    actions.className = "kd-confirm__actions";
    const cancel = document.createElement("button");
    cancel.type = "button";
    cancel.className = "kd-confirm__cancel";
    cancel.textContent = "Hủy";
    cancel.autofocus = true;
    const accept = document.createElement("button");
    accept.type = "button";
    accept.className = `kd-confirm__accept${options.tone === "danger" ? " kd-confirm__accept--danger" : ""}`;
    accept.textContent = options.confirmLabel;
    actions.append(cancel, accept);
    panel.append(heading, description, actions);
    dialog.append(panel);

    let settled = false;
    const finish = (confirmed: boolean) => {
      if (settled) return;
      settled = true;
      dialog.remove();
      isOpen = false;
      if (previousFocus instanceof HTMLElement && previousFocus.isConnected) {
        previousFocus.focus({ preventScroll: true });
      }
      resolve(confirmed);
    };

    cancel.addEventListener("click", () => dialog.close("cancel"));
    accept.addEventListener("click", () => dialog.close("confirm"));
    dialog.addEventListener("cancel", (event) => {
      event.preventDefault();
      dialog.close("cancel");
    });
    dialog.addEventListener("close", () => finish(dialog.returnValue === "confirm"), { once: true });

    try {
      document.body.append(dialog);
      dialog.showModal();
      cancel.focus();
    } catch (error) {
      console.error("Không thể mở hộp thoại xác nhận:", error);
      finish(false);
    }
  });
}
