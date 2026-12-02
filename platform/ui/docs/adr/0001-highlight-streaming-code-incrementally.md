# Highlight streaming code incrementally

Retokenizing an entire code block for every streamed delta repeats work on an unchanged prefix. Cache complete lines and the Shiki grammar state at their boundary; append newly complete lines and reprocess only the changing tail. Reset the cache on a language/highlighter change or a non-prefix edit. ANSI carries no grammar state, so its lines use the same independent decoding whether received together or streamed.

Strip one trailing delimiter so framing does not create a phantom last line. Give genuinely empty rendered lines a newline child so copying a selection preserves intentional blank lines.
