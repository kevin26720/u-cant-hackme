import '@testing-library/jest-dom';

// Silence console.error in tests (React DOM warnings) — comment out to debug
const originalError = console.error;
beforeAll(() => {
  console.error = (...args: unknown[]) => {
    const msg = String(args[0]);
    if (
      msg.includes('Warning:') ||
      msg.includes('act(') ||
      msg.includes('ReactDOM.render is no longer supported')
    )
      return;
    originalError(...args);
  };
});
afterAll(() => {
  console.error = originalError;
});
