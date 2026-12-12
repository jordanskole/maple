import { Component, type ReactNode } from "react";

type Props = { resetKey: string; fallback: ReactNode; children: ReactNode };
type State = { failed: boolean; resetKey: string };

/** Shows `fallback` if its children throw, and tries them again when `resetKey` changes. Logs nothing itself. */
export default class TextBoundary extends Component<Props, State> {
  state: State = { failed: false, resetKey: this.props.resetKey };

  static getDerivedStateFromError(): Partial<State> {
    return { failed: true };
  }

  static getDerivedStateFromProps(props: Props, state: State): State | null {
    return props.resetKey === state.resetKey ? null : { failed: false, resetKey: props.resetKey };
  }

  render() {
    return this.state.failed ? this.props.fallback : this.props.children;
  }
}
