# YouTube Kid Filter (local AI)

Hides YouTube videos that aren't suitable for kids. Video titles stay visible, but every
thumbnail is covered with a black "Checking video…" box until the AI running in LM Studio
on your PC says it's OK. Videos the AI rejects get a red block sign instead of a thumbnail.
They can still be opened in case the AI got it wrong, but the player first asks
"Are you sure you want to view it?". If the AI can't be reached, thumbnails stay covered
and a small red note appears in the corner.

---

## 1. Set up LM Studio on the PC (once)

1. **Download a vision model.** In LM Studio's Discover tab, look in Staff Picks for:
   - **Gemma 4 12B QAT** (recommended): best judgement for its size. It's about 7 GB, so it fits
     entirely on a GPU with 12–16 GB of video memory. "QAT" means it was trained to run in this
     smaller 4-bit form, so it's more accurate than an ordinary 4-bit download of the same size.
   - **Gemma 4 E4B**: faster, but less accurate
   The model has to support images (LM Studio shows an eye/"Vision" icon) to check thumbnails.
   The extension doesn't need "Tools" or "Reasoning", so it doesn't matter whether a model has them.
2. **Load the model** with GPU offload set to the maximum. If the model has a
   **thinking/reasoning** switch, turn it **off**: thinking makes every check much slower and
   doesn't help with this simple yes/no question.
3. **Start the server:** open the Developer tab, then *Start server* (port 1234). In the server settings, turn on:
   - **Serve on Local Network**, so the laptop can use it
   - **Enable CORS**
   - If **Require Authentication** is on, create an API token there and paste it into the
     extension's **API token** setting. Otherwise you'll get "HTTP 401".
4. If LM Studio unloads models when they're idle, turn that off or make the time longer.
5. **Windows Firewall:** when Windows asks, allow LM Studio on **Private networks**.
   Your home Wi-Fi/Ethernet must be set to *Private* (Settings, then Network, then Properties).
6. **Find the PC's IP address:** open Command Prompt, type `ipconfig`, and look for
   "IPv4 Address", e.g. `192.168.1.50`. It's best to give the PC a fixed address
   in your router (look for "DHCP reservation") so the address doesn't change.

## 2. Install the extension

**Brave (easiest, stays installed):**
1. Unzip this folder somewhere it won't be deleted, e.g. `C:\KidFilter`.
2. Go to `brave://extensions`, turn on **Developer mode** (top right), and click **Load unpacked**.
3. Select the unzipped folder.

**Firefox:**
- Quick test: go to `about:debugging`, then *This Firefox*, then **Load Temporary Add-on**, and pick
  `manifest.json`. *Firefox removes it when it restarts.*
- To keep it installed: make a free account at addons.mozilla.org/developers and choose
  *Submit a New Add-on*, then **"On your own"**. Upload the zip. A few minutes later you can
  download a signed `.xpi` file. Drag that file into Firefox on each machine.
- If the connection test fails in Firefox, go to `about:addons`, open this extension, then *Permissions*,
  and allow access to all websites.

## 3. Settings

Click the extension's icon (pin it from the puzzle-piece menu) to open the settings.

- **Server address**
  - On the PC: `http://localhost:1234`
  - On the laptop: `http://192.168.1.50:1234` (your PC's IP)
- Click **Test connection & load models**, pick the model, then click **Save**.
- Reload any open YouTube tabs.

Other settings:
- **Child's age:** the AI is stricter for younger children.
- **Always allowed channels:** channels you trust skip the AI check, which makes them faster too.
- **Always blocked words:** instant block, no AI needed. Some Serbian words are included. Write words in Latin script without accents: Cyrillic and č/ć/š/ž/đ match automatically, and `*` means "any ending" (e.g. `horor*`).
- **Extra instructions:** plain-English rules, e.g. *"Block loud gaming YouTubers. Allow Bluey and Numberblocks."*
- **Recently blocked:** the list of blocked videos. Click *Unblock* if something was blocked by mistake, or *Unblock all* to allow every video in the list.
- **Clear cache:** makes the AI re-check every video. Use it after you change the rules.

## Good to know

- The first visit to the home page takes a while (each video takes about 1–2 s on a 16 GB gaming GPU).
  Answers are saved, so videos you've seen before appear instantly.
- Thumbnails appear by themselves as each check finishes. You don't need to refresh.
- When a video is opened (clicked, from a link, or by autoplay), the player is covered with
  "Checking this video…" until the AI answers. If the AI blocks it or can't check it, the player
  asks "Are you sure you want to view it?". *Yes, watch it* plays it, for this tab only.
  It doesn't unblock the video; use *Unblock* in the settings for that.
- Hover previews are turned off for videos that haven't been approved.
- The laptop only works while the PC is on and LM Studio's server is running.
- AI can make mistakes. Look through the "Recently blocked" list now and then, and add
  channels you trust to the allowed list.
- If YouTube changes its page design, some thumbnails may stay blank. That's the safe way
  for it to fail, but the extension may need an update.

## License

MIT. See [LICENSE](LICENSE).
