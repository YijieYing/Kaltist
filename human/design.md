Kaltist设计文档
2026.12.2

叫做Kaltist：它由我和PRTS共同创造，它将如同明日方舟的凯尔希医生行走在大地之上，有朝一日脱离我，自己成长。

agent基座：deepseek harness

今天用了DSH的封装版，一个很好的印象是：可以在右下角（claude/gpt切模型的地方切换所有api来源渠道）；
我喜欢这个前端的黑色版，很帅气；说起设计，我觉得opencode的像素风也很不错；或许有必要突破左边session列右边聊天界面的形式，不过这个再看；
显示token和cache hit非常重要；


还有的不足：
DSH目前似乎没有实现双工流，需要能在流式请求的当中插入新的prompt；但推理模型会和gpt的api流式方式有不同吗？



有待研究的问题：
同个agent用不同基座模型；
有没有可能用更高的agent harness让坏（小）模型达到好（大）模型的能力；
super agent怎么往里接；
怎么做agent RSI？
