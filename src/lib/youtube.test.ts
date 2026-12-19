import { expect, test } from "bun:test";
import { parseWatchPage, youtubeId } from "./youtube";

const id = "PCV59KRO6z8";

test("recognizes YouTube video links without forwarding tracking parameters", () => {
  for (const path of [
    "www.youtube.com/watch?list=abc&v=" + id,
    "youtu.be/" + id + "?si=abc",
    "m.youtube.com/shorts/" + id,
    "youtube.com/live/" + id,
    "www.youtube-nocookie.com/embed/" + id,
  ])
    expect(youtubeId(new URL("https://" + path))).toBe(id);
  for (const path of [
    "youtube.com.example.org/watch?v=" + id,
    "youtube.com/@vlogbrothers",
    "youtube.com/watch?v=invalid",
    "youtu.be/invalid%2Fid",
  ])
    expect(youtubeId(new URL("https://" + path))).toBeNull();
});

test("reads the matching video and filters link lists without dropping chapters", () => {
  const videoDetails = {
    videoId: id,
    title: "Who Edited This? ",
    author: "vlogbrothers",
    lengthSeconds: "1527",
    shortDescription:
      "How video changed.\n\nJoin us: https://example.org\nOther links:\n#video\n00:00 Introduction\n02:15 Editing",
  };
  const html =
    "<script>var ytInitialPlayerResponse = " + JSON.stringify({ videoDetails }) + ";</script>";
  expect(parseWatchPage(html, id)).toEqual({
    title: "Who Edited This?",
    channel: "vlogbrothers",
    durationSeconds: 1527,
    description: "How video changed. 00:00 Introduction 02:15 Editing",
  });
  expect(parseWatchPage(html, "another-id")).toBeNull();
  expect(parseWatchPage("var ytInitialPlayerResponse = {bad};</script>", id)).toBeNull();
  expect(parseWatchPage("Consent required", id)).toBeNull();
});
