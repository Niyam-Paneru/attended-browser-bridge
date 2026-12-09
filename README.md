# Attended Browser Bridge

The form timed out, so I clicked **Submit** again. Maybe the first click lacked conviction.

The server had already saved my support ticket. This local browser demo catches the repeat click, looks up the original ticket, and shows what actually happened.

<a name="run-it-locally"></a>

**[Watch the replay](docs/media/demo.gif)** · [Try the form on your machine](RUN.md#run-it-locally)

[![Browser recording of a support ticket timing out, a repeat write being blocked, and the original ticket being verified.](docs/media/demo.gif)](docs/media/demo.webm)

**Count the tickets.** Two attempts, one request to create a ticket, one ticket in storage. In the local demo, choose **Challenge the readback** to see what happens when the receipt comes back wrong.

<a name="browser-checks-and-recording"></a>

[See the recorded events](docs/media/recording.json) · [Reproduce the browser checks](RUN.md#browser-checks-and-recording) · [Read the failure cases](docs/failure-modes.md)
