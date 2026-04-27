/** @vitest-environment jsdom */

import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ChatInput } from "./ChatInput";

describe("ChatInput", () => {
  afterEach(() => {
    cleanup();
  });

  it("focuses the input on mount", async () => {
    render(<ChatInput onSend={vi.fn()} />);

    const input = screen.getByPlaceholderText("Digite sua resposta...");

    await waitFor(() => {
      expect(document.activeElement).toBe(input);
    });
  });

  it("restores focus when the input becomes enabled again", async () => {
    const onSend = vi.fn();
    const { rerender } = render(<ChatInput onSend={onSend} disabled />);

    rerender(<ChatInput onSend={onSend} disabled={false} />);

    const input = screen.getByPlaceholderText("Digite sua resposta...");

    await waitFor(() => {
      expect(document.activeElement).toBe(input);
    });
  });
});
