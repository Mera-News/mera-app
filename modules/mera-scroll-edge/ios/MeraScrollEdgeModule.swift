// iOS 26 and later blur the top edge of whichever scroll view UIKit takes for the screen's content.
// React Native has no prop for it, and react-native-screens sets it on one scroll view per screen.

import ExpoModulesCore

public class MeraScrollEdgeModule: Module {
  public func definition() -> ModuleDefinition {
    Name("MeraScrollEdge")
    View(NoTopEdgeBlurView.self) {}
  }
}

/// Draws nothing: turns off the top edge effect of the scroll view it is inside, each time it is shown.
class NoTopEdgeBlurView: ExpoView {
  override func didMoveToWindow() {
    super.didMoveToWindow()
    guard #available(iOS 26.0, *), window != nil else { return }
    var ancestor = superview
    while let view = ancestor, !(view is UIScrollView) { ancestor = view.superview }
    (ancestor as? UIScrollView)?.topEdgeEffect.isHidden = true
  }
}
