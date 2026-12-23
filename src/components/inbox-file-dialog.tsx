import { Button } from "@/components/button";
import { LinkButton } from "@/components/link-button";
import { staticUrl } from "@/lib/static-url";

const INBOX_FILES = await staticUrl("inbox-files.js");

export const InboxFileDialog = () => (
  <>
    <dialog
      id="inbox-file"
      aria-labelledby="file-status"
      class="m-auto w-[min(26rem,92vw)] rounded-2xl border border-border bg-white p-5 text-text shadow-paper backdrop:bg-black/40"
    >
      <p id="file-status" role="status" class="break-all" />
      <form method="dialog" class="mt-4 flex flex-wrap justify-end gap-2">
        <Button type="submit" variant="ghost">
          Close
        </Button>
        <span hidden>
          <Button>Open or save</Button>
        </span>
        <span hidden>
          <LinkButton href="#" target="_blank" rel="noopener">
            Download
          </LinkButton>
        </span>
      </form>
    </dialog>
    <script src={INBOX_FILES} defer />
  </>
);
