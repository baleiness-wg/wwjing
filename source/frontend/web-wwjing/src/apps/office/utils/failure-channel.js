// 失败通道：业务层只声明“发生了什么”，展示层决定“怎么告诉用户”。
// 业务、协议、状态层不得直接调用 UI 提示库；所有失败都通过这里上报。
export function createFailureChannel() {
  const listeners = new Set();

  return {
    report(failure) {
      const event = { level: "error", ...failure };
      for (const listener of listeners) listener(event);
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    }
  };
}
