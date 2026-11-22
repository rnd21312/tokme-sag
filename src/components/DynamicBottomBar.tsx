import React, { useState } from 'react';
import { ArrowUp, Bot } from 'lucide-react';

export const DynamicBottomBar: React.FC<{
  onOpenChatWithPrompt: (prompt: string) => void;
}> = ({ onOpenChatWithPrompt }) => {
  const [text, setText] = useState('');

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    const prompt = text.trim();
    if (!prompt) return;

    setText('');
    onOpenChatWithPrompt(prompt);
  };

  return (
    <div className="flex-none w-full max-w-md mx-auto px-3.5 pb-2.5 pt-1 pb-safe">
      <form
        onSubmit={handleSubmit}
        aria-label="ارسال پیام به گفت‌وگو"
        className="floating-dock h-[56px] px-1.5 flex items-center gap-1.5"
      >
        <Bot className="w-5 h-5 mx-2 text-[#0891B2] shrink-0" aria-hidden="true" />
        <input
          type="text"
          value={text}
          onChange={(event) => setText(event.target.value)}
          aria-label="پیام به ایجنت"
          placeholder="دربارهٔ این بخش از ایجنت بپرس…"
          className="flex-1 min-w-0 bg-transparent h-10 px-1.5 text-xs focus:outline-none"
        />
        <button
          type="submit"
          disabled={!text.trim()}
          aria-label="ارسال به گفت‌وگو"
          className="w-10 h-10 rounded-[18px] bg-[#0E1116] text-white flex items-center justify-center shrink-0 disabled:opacity-35"
        >
          <ArrowUp className="w-4 h-4" aria-hidden="true" />
        </button>
      </form>
    </div>
  );
};
