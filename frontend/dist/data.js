const SUPABASE_URL = "https://xddphuxfcucmjokcpkex.supabase.co";
const SUPABASE_ANON_KEY = "sb_publishable_Zi16ftqqnKWSyC0RJ9kKzQ_uZln61Ou";

const supabaseConfigured =
  !SUPABASE_URL.includes("YOUR-PROJECT") &&
  !SUPABASE_ANON_KEY.includes("YOUR-SUPABASE");

const supabaseClient = supabaseConfigured
  ? window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY)
  : null;

function normalizeCategories(value) {
  if (Array.isArray(value)) return value;
  return value ? [value] : [];
}

window.fieldnotesSubcategories = [
  { value: "expert-desk", label: "Expert desk" },
  { value: "client", label: "Client" },
  { value: "progress", label: "Progress" },
  { value: "testing", label: "Testing" }
];

function normalizeAttachments(post) {
  if (Array.isArray(post.attachments)) return post.attachments;
  return post.attachment_url ? [{ type: post.attachment_type || "link", url: post.attachment_url }] : [];
}

function isMissingSubcategoryError(error) {
  return error?.code === "PGRST204" ||
    (error?.message || "").toLowerCase().includes("sub_category");
}

function richTextEscape(value) {
  return String(value).replace(/[&<>"']/g, char => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#039;"
  })[char]);
}

const richTextTags = new Set(["H1", "H2", "H3", "H4", "P", "BR", "STRONG", "B", "EM", "I", "U", "MARK", "SPAN", "UL", "OL", "LI", "CODE", "TABLE", "THEAD", "TBODY", "TR", "TH", "TD"]);
const richTextColorPattern = /^(?:#[0-9a-f]{3,8}|rgba?\(\s*\d{1,3}\s*,\s*\d{1,3}\s*,\s*\d{1,3}(?:\s*,\s*(?:0|1|0?\.\d+))?\s*\))$/i;
// Text colours from the toolbar (grey and blue, both readable on the dark background).
// Any other text colour is dropped, so pasted text never ends up unreadable.
const richTextTextColors = new Map([["rgb(181, 179, 168)", "#b5b3a8"], ["rgb(142, 197, 255)", "#8ec5ff"]]);
function richTextTextColor(node) {
  const probe = document.createElement("span");
  probe.style.color = node.getAttribute("color") || node.style.color || "";
  return richTextTextColors.get(probe.style.color) || "";
}
// Languages a code block can be set to (value = highlight.js name).
const richTextCodeLanguages = [
  ["plaintext", "Plain text"], ["javascript", "JavaScript"], ["typescript", "TypeScript"],
  ["xml", "HTML"], ["css", "CSS"], ["json", "JSON"], ["bash", "Terminal"], ["python", "Python"], ["sql", "SQL"]
];
const richTextCodeLanguageSet = new Set(richTextCodeLanguages.map(([value]) => value));
// Text of a code block with its line breaks; the editor may add <br> or <div> lines.
function richTextCodeText(node) {
  if (node.nodeType === Node.TEXT_NODE) return node.textContent;
  if (node.nodeType !== Node.ELEMENT_NODE) return "";
  if (node.tagName === "BR") return "\n";
  const inner = [...node.childNodes].map(richTextCodeText).join("");
  return ["DIV", "P"].includes(node.tagName) ? `\n${inner}` : inner;
}
const richTextTableParts = new Set(["TABLE", "THEAD", "TBODY", "TR"]);
// Photos in a post's text must come from the post-media bucket in our Supabase storage.
const richTextImagePrefix = `${SUPABASE_URL}/storage/v1/object/public/post-media/`;
function sanitizeRichText(value) {
  const source = String(value || "");
  if (!source.includes("<")) return richTextEscape(source).replace(/\r?\n/g, "<br>");
  const template = document.createElement("template");
  template.innerHTML = source;
  const clean = node => {
    if (node.nodeType === Node.TEXT_NODE) {
      // Whitespace between table rows/cells is layout noise, not content.
      if (richTextTableParts.has(node.parentNode?.tagName) && !node.textContent.trim()) return "";
      return richTextEscape(node.textContent);
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return "";
    // Code block: only its plain text and a known language are kept.
    if (node.tagName === "PRE") {
      const language = richTextCodeLanguageSet.has(node.dataset.lang) ? node.dataset.lang : "plaintext";
      const code = richTextCodeText(node).replace(/^\n/, "").replace(/\n$/, "");
      return `<pre data-lang="${language}"><code>${richTextEscape(code)}</code></pre>`;
    }
    // Photo in the text: only images uploaded to our own storage, with a caption and a size.
    if (node.tagName === "FIGURE") {
      const image = node.querySelector("img");
      const src = image?.getAttribute("src") || "";
      if (!src.startsWith(richTextImagePrefix)) return "";
      const size = ["full", "medium", "small"].includes(node.dataset.size) ? node.dataset.size : "full";
      const caption = (node.querySelector("figcaption")?.textContent || "").trim();
      return `<figure class="rich-image" data-size="${size}"><img src="${richTextEscape(src)}" alt="${richTextEscape(caption || image.getAttribute("alt") || "")}"><figcaption>${richTextEscape(caption)}</figcaption></figure>`;
    }
    if (node.tagName === "IMG") {
      // A loose image (e.g. pasted HTML) is kept only when it comes from our storage.
      const src = node.getAttribute("src") || "";
      return src.startsWith(richTextImagePrefix)
        ? `<figure class="rich-image" data-size="full"><img src="${richTextEscape(src)}" alt=""><figcaption></figcaption></figure>`
        : "";
    }
    const color = node.style.backgroundColor;
    const safeColor = richTextColorPattern.test(color);
    const textColor = richTextTextColor(node);
    const style = safeColor
      ? ` style="background-color:${color};color:#171714"`
      : textColor ? ` style="color:${textColor}"` : "";
    if (!richTextTags.has(node.tagName)) {
      const contents = [...node.childNodes].map(clean).join("");
      return style ? `<span${style}>${contents}</span>` : contents;
    }
    if (node.tagName === "BR") return "<br>";
    return `<${node.tagName.toLowerCase()}${style}>${[...node.childNodes].map(clean).join("")}</${node.tagName.toLowerCase()}>`;
  };
  return [...template.content.childNodes].map(clean).join("");
}
// The first photo placed in a post's text (used as card cover when there is no attachment).
function richTextFirstImage(value) {
  const template = document.createElement("template");
  template.innerHTML = String(value || "");
  const src = template.content.querySelector("img")?.getAttribute("src") || "";
  return src.startsWith(richTextImagePrefix) ? src : "";
}
function richTextPlainText(value) {
  const template = document.createElement("template");
  template.innerHTML = String(value || "");
  return template.content.textContent || "";
}
function setupRichTextToolbar(toolbar, editor) {
  if (!toolbar || !editor) return;
  const wrapper = toolbar.closest(".rich-text-editor-wrap");
  const updateStickyState = () => {
    if (!wrapper) return;
    const availableHeight = Math.max(window.innerHeight - toolbar.offsetHeight - 80, 320);
    const isLong = editor.scrollHeight > availableHeight;
    wrapper.classList.toggle("is-long", isLong);
    if (isLong) {
      wrapper.style.setProperty("--rich-toolbar-stop-space", `${toolbar.offsetHeight + 72}px`);
    } else {
      wrapper.style.removeProperty("--rich-toolbar-stop-space");
    }
  };
  editor.addEventListener("input", updateStickyState);
  window.addEventListener("resize", updateStickyState);
  if (window.ResizeObserver) new ResizeObserver(updateStickyState).observe(editor);
  requestAnimationFrame(updateStickyState);

  toolbar.addEventListener("mousedown", event => {
    const button = event.target.closest("button");
    if (!button) return;
    event.preventDefault();
    editor.focus();
    if (button.dataset.command === "clearHighlight") {
      document.execCommand("removeFormat", false);
      document.execCommand("formatBlock", false, "p");
      document.execCommand("hiliteColor", false, "transparent");
      document.execCommand("foreColor", false, "#f5f0e6");
    } else {
      document.execCommand(button.dataset.command, false, button.dataset.value || null);
    }
    if (button.dataset.command === "hiliteColor") {
      document.execCommand("foreColor", false, "#171714");
    }
    updateStickyState();
  });
  // Code blocks, inline code and tables (js/rich-blocks.js).
  window.setupRichBlocks?.(toolbar, editor);
}
// Key takeaway / AI use: plain text where a line starting with "- ", "* " or "• "
// becomes a bullet point; other lines stay paragraphs (single line breaks kept).
const noteBulletPattern = /^\s*[-*•]\s+/;
function noteTextMarkup(value) {
  const lines = String(value || "").replace(/\r\n?/g, "\n").split("\n");
  const blocks = [];
  let list = null;
  let paragraph = null;
  for (const line of lines) {
    if (noteBulletPattern.test(line)) {
      paragraph = null;
      if (!list) blocks.push(list = { type: "ul", items: [] });
      list.items.push(line.replace(noteBulletPattern, ""));
    } else if (!line.trim()) {
      list = paragraph = null;
    } else {
      list = null;
      if (!paragraph) blocks.push(paragraph = { type: "p", items: [] });
      paragraph.items.push(line);
    }
  }
  const html = blocks.map(block => block.type === "ul"
    ? `<ul>${block.items.map(item => `<li>${richTextEscape(item)}</li>`).join("")}</ul>`
    : `<p>${block.items.map(richTextEscape).join("<br>")}</p>`).join("");
  return `<div class="note-text">${html}</div>`;
}
// In the textarea, Enter on a bullet line starts the next bullet;
// Enter on an empty bullet ends the list.
function setupBulletTextarea(textarea) {
  if (!textarea || textarea.dataset.bullets) return;
  textarea.dataset.bullets = "true";
  textarea.addEventListener("keydown", event => {
    if (event.key !== "Enter" || event.shiftKey || event.isComposing) return;
    const { value, selectionStart, selectionEnd } = textarea;
    if (selectionStart !== selectionEnd) return;
    const lineStart = value.lastIndexOf("\n", selectionStart - 1) + 1;
    const line = value.slice(lineStart, selectionStart);
    const marker = line.match(noteBulletPattern)?.[0];
    if (!marker) return;
    event.preventDefault();
    if (!line.slice(marker.length).trim()) {
      textarea.setRangeText("", lineStart, selectionStart, "end");
    } else {
      const next = "\n" + marker;
      if (textarea.maxLength > 0 && value.length + next.length > textarea.maxLength) return;
      textarea.setRangeText(next, selectionStart, selectionEnd, "end");
    }
    textarea.dispatchEvent(new Event("input", { bubbles: true }));
  });
}
window.noteTextMarkup = noteTextMarkup;
window.setupBulletTextarea = setupBulletTextarea;
window.richTextCodeLanguages = richTextCodeLanguages;
window.sanitizeRichText = sanitizeRichText;
window.richTextPlainText = richTextPlainText;
window.richTextFirstImage = richTextFirstImage;
window.setupRichTextToolbar = setupRichTextToolbar;

window.fieldnotesData = {
  configured: supabaseConfigured,
  async getPosts(includeDeleted = false) {
    if (!supabaseClient) return [];

    // Visitors without a team login read the published posts through the Node server
    // (it checks the access-code cookie). The database is not readable for them directly.
    const teamSession = await this.getSession();
    if (!teamSession && !includeDeleted) {
      const response = await fetch("/api/posts", { credentials: "same-origin", headers: { Accept: "application/json" } });
      if (response.status === 401) {
        const returnUrl = window.location.pathname + window.location.search + window.location.hash;
        window.location.replace(`/access.html?return=${encodeURIComponent(returnUrl)}`);
        return [];
      }
      if (!response.ok) throw new Error("Posts are temporarily unavailable.");
      const { posts } = await response.json();
      return posts.map(post => ({
        ...post,
        category: normalizeCategories(post.category),
        attachments: normalizeAttachments(post)
      }));
    }

    let postsQuery = supabaseClient
      .from("posts")
      .select("id, category, sub_category, title, body, conclusion, ai_usage, attachment_type, attachment_url, attachments, author_id, date, deleted_at");
    if (!includeDeleted) postsQuery = postsQuery.is("deleted_at", null);
    let { data, error } = await postsQuery.order("date", { ascending: false });

    if (error && isMissingSubcategoryError(error)) {
      postsQuery = supabaseClient
        .from("posts")
        .select("id, category, title, body, conclusion, ai_usage, attachment_type, attachment_url, attachments, author_id, date, deleted_at");
      if (!includeDeleted) postsQuery = postsQuery.is("deleted_at", null);
      ({ data, error } = await postsQuery.order("date", { ascending: false }));
    }

    if (error) throw error;

    let posts = (data || []).map(post => ({ ...post, attachments: normalizeAttachments(post) }));
    if (teamSession && !includeDeleted) {
      const sharedDrafts = (await this.getDrafts()).filter(draft => draft.is_shared);
      posts = [
        ...posts,
        ...sharedDrafts.map(draft => ({
          ...draft,
          date: draft.updated_at,
          is_draft: true,
          category: normalizeCategories(draft.category),
          attachments: normalizeAttachments(draft)
        }))
      ];
    }

    const authorIds = [...new Set(posts.map(post => post.author_id).filter(Boolean))];
    if (!authorIds.length) return posts;

    const { data: profiles, error: profileError } = await supabaseClient
      .from("profiles")
      .select("id, display_name, avatar_url")
      .in("id", authorIds);

    if (profileError) throw profileError;
    const profileById = new Map((profiles || []).map(profile => [profile.id, profile]));

    return posts
      .map(post => {
      const profile = profileById.get(post.author_id);
      return {
        ...post,
        category: normalizeCategories(post.category),
        author_name: profile?.display_name || post.author_name,
        author_avatar: profile?.avatar_url || post.author_avatar,
        attachments: normalizeAttachments(post)
      };
      })
      .sort((first, second) => new Date(second.date) - new Date(first.date));
  },
  async addPost(post) {
    if (!supabaseClient) throw new Error("Supabase is not configured.");

    const session = await this.getSession();
    if (!session?.user?.id) throw new Error("You must be logged in.");

    const { data, error } = await supabaseClient
      .from("posts")
      .insert({ ...post, author_id: session.user.id })
      .select()
      .single();

    if (error) throw error;
    return { ...data, category: normalizeCategories(data?.category) };
  },
  async updatePost(id, post) {
    if (!supabaseClient) throw new Error("Supabase is not configured.");

    const session = await this.getSession();
    if (!session?.user?.id) throw new Error("You must be logged in.");

    const { data, error } = await supabaseClient
      .from("posts")
      .update(post)
      .eq("id", id)
      .select()
      .maybeSingle();

    if (error) throw error;
    if (!data) {
      throw new Error("The note could not be updated. Check that the posts update policy allows your account to edit its own notes.");
    }
    return data;
  },
  async getProfile() {
    if (!supabaseClient) return null;
    const session = await this.getSession();
    if (!session?.user?.id) return null;

    const { data, error } = await supabaseClient
      .from("profiles")
      .select("display_name, avatar_url")
      .eq("id", session.user.id)
      .maybeSingle();

    if (error) throw error;
    return data;
  },
  async saveProfile(profile) {
    if (!supabaseClient) throw new Error("Supabase is not configured.");
    const session = await this.getSession();
    if (!session?.user?.id) throw new Error("You must be logged in.");

    const { data, error } = await supabaseClient
      .from("profiles")
      .upsert({ id: session.user.id, ...profile })
      .select()
      .single();

    if (error) throw error;
    return data;
  },
  async uploadAvatar(file) {
    if (!supabaseClient) throw new Error("Supabase is not configured.");
    if (!file || !file.type.startsWith("image/")) {
      throw new Error("Please choose an image.");
    }
    if (file.size > 5 * 1024 * 1024) {
      throw new Error("The image must be smaller than 5 MB.");
    }

    const { data: userData, error: userError } = await supabaseClient.auth.getUser();
    if (userError) throw new Error(`authentication check failed: ${userError.message}`);
    if (!userData.user?.id) {
      throw new Error("No active Supabase login. Log out and log in again.");
    }

    const extension = file.name.split(".").pop()?.toLowerCase() || "jpg";
    const path = `${userData.user.id}/avatar-${Date.now()}.${extension}`;
    const { error: uploadError } = await supabaseClient.storage
      .from("avatars")
      .upload(path, file, { cacheControl: "3600", upsert: true });

    if (uploadError) throw uploadError;
    return supabaseClient.storage.from("avatars").getPublicUrl(path).data.publicUrl;
  },
  async uploadPostMedia(files) {
    if (!supabaseClient) throw new Error("Supabase is not configured.");
    const session = await this.getSession();
    if (!session?.user?.id) throw new Error("You must be logged in.");
    const selectedFiles = [...files];
    if (selectedFiles.some(file => !file.type.startsWith("image/") && !file.type.startsWith("video/"))) {
      throw new Error("Only image and video files can be uploaded.");
    }
    if (selectedFiles.some(file => file.size > 50 * 1024 * 1024)) {
      throw new Error("Each photo or video must be smaller than 50 MB.");
    }
    return Promise.all(selectedFiles.map(async file => {
      const extension = file.name.split(".").pop()?.toLowerCase() || "bin";
      const path = `${session.user.id}/post-${Date.now()}-${crypto.randomUUID()}.${extension}`;
      const { error } = await supabaseClient.storage.from("post-media").upload(path, file, {
        cacheControl: "3600",
        upsert: false
      });
      if (error) throw error;
      return {
        type: file.type.startsWith("video/") ? "video" : "image",
        url: supabaseClient.storage.from("post-media").getPublicUrl(path).data.publicUrl,
        name: file.name
      };
    }));
  },
  async deletePost(id) {
    if (!supabaseClient) throw new Error("Supabase is not configured.");
    const { error } = await supabaseClient.from("posts").update({ deleted_at: new Date().toISOString() }).eq("id", id);
    if (error) throw error;
  },
  async restorePost(id) {
    if (!supabaseClient) throw new Error("Supabase is not configured.");
    const { error } = await supabaseClient.from("posts").update({ deleted_at: null }).eq("id", id);
    if (error) throw error;
  },
  async permanentlyDeletePost(id) {
    if (!supabaseClient) throw new Error("Supabase is not configured.");
    const { error } = await supabaseClient.from("posts").delete().eq("id", id);
    if (error) throw error;
  },
  async getChatMessages() {
    if (!supabaseClient) return [];

    const { data, error } = await supabaseClient
      .from("team_messages")
      .select("id, message, author_id, created_at")
      .order("created_at", { ascending: true });

    if (error) throw error;

    const authorIds = [...new Set((data || []).map(item => item.author_id).filter(Boolean))];
    if (!authorIds.length) return data || [];

    const { data: profiles, error: profileError } = await supabaseClient
      .from("profiles")
      .select("id, display_name, avatar_url")
      .in("id", authorIds);

    if (profileError) throw profileError;
    const profileById = new Map((profiles || []).map(profile => [profile.id, profile]));
    return (data || []).map(item => ({
      ...item,
      author_name: profileById.get(item.author_id)?.display_name || "PKL Studio team",
      author_avatar: profileById.get(item.author_id)?.avatar_url || null
    }));
  },
  async addChatMessage(message) {
    if (!supabaseClient) throw new Error("Supabase is not configured.");

    const session = await this.getSession();
    if (!session?.user?.id) throw new Error("You must be logged in.");

    const { error } = await supabaseClient
      .from("team_messages")
      .insert({ message, author_id: session.user.id });

    if (error) throw error;
  },
  subscribeToChatMessages(callback) {
    if (!supabaseClient) return () => {};

    const channel = supabaseClient
      .channel("team-messages-live")
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "team_messages" },
        callback
      )
      .subscribe();

    return () => {
      supabaseClient.removeChannel(channel);
    };
  },
  async updateChatMessage(id, message) {
    if (!supabaseClient) throw new Error("Supabase is not configured.");
    const session = await this.getSession();
    if (!session?.user?.id) throw new Error("You must be logged in.");

    const { error } = await supabaseClient
      .from("team_messages")
      .update({ message })
      .eq("id", id)
      .eq("author_id", session.user.id);

    if (error) throw error;
  },
  async deleteChatMessage(id) {
    if (!supabaseClient) throw new Error("Supabase is not configured.");
    const session = await this.getSession();
    if (!session?.user?.id) throw new Error("You must be logged in.");

    const { error } = await supabaseClient
      .from("team_messages")
      .delete()
      .eq("id", id)
      .eq("author_id", session.user.id);

    if (error) throw error;
  },
  async getDraft(id = null) {
    const drafts = await this.getDrafts();
    return id === null ? drafts[0] || null : drafts.find(draft => String(draft.id) === String(id)) || null;
  },
  async getDrafts(includeDeleted = false) {
    if (!supabaseClient) return [];
    const session = await this.getSession();
    if (!session?.user?.id) return [];

    let draftsQuery = supabaseClient
      .from("team_drafts")
      .select("id, category, sub_category, title, body, conclusion, ai_usage, attachment_type, attachment_url, attachments, author_id, is_shared, updated_at, deleted_at")
      .or(`author_id.eq.${session.user.id},is_shared.eq.true`);
    if (!includeDeleted) draftsQuery = draftsQuery.is("deleted_at", null);
    let { data, error } = await draftsQuery.order("updated_at", { ascending: false });

    if (error && isMissingSubcategoryError(error)) {
      draftsQuery = supabaseClient
        .from("team_drafts")
        .select("id, category, title, body, conclusion, ai_usage, attachment_type, attachment_url, attachments, author_id, is_shared, updated_at, deleted_at")
        .or(`author_id.eq.${session.user.id},is_shared.eq.true`);
      if (!includeDeleted) draftsQuery = draftsQuery.is("deleted_at", null);
      ({ data, error } = await draftsQuery.order("updated_at", { ascending: false }));
    }

    if (error) throw error;
    return (data || []).map(draft => ({
      ...draft,
      category: normalizeCategories(draft.category),
      attachments: normalizeAttachments(draft)
    }));
  },
  async saveDraft(draft) {
    if (!supabaseClient) throw new Error("Supabase is not configured.");
    const session = await this.getSession();
    if (!session?.user?.id) throw new Error("You must be logged in.");

    const draftId = draft.id;
    const draftValues = {
      category: Array.isArray(draft.category) ? draft.category : [draft.category],
      sub_category: draft.sub_category || null,
      title: draft.title,
      body: draft.body,
      conclusion: draft.conclusion,
      ai_usage: draft.ai_usage,
      attachment_type: draft.attachment_type,
      attachment_url: draft.attachment_url,
      attachments: Array.isArray(draft.attachments) ? draft.attachments : [],
      author_id: session.user.id,
      is_shared: Boolean(draft.is_shared),
      updated_at: new Date().toISOString(),
      deleted_at: null
    };
    let query = supabaseClient.from("team_drafts");
    const { error } = draftId
      ? await query.update(draftValues).eq("id", draftId).eq("author_id", session.user.id)
      : await query.insert(draftValues);

    if (error) throw error;
  },
  async publishDraft(id) {
    if (!supabaseClient) throw new Error("Supabase is not configured.");
    const session = await this.getSession();
    if (!session?.user?.id) throw new Error("You must be logged in.");

    const draft = await this.getDraft(id);
    if (!draft) throw new Error("Draft not found or you do not have access to it.");

    const { data, error } = await supabaseClient
      .from("posts")
      .insert({
        category: draft.category,
        sub_category: draft.sub_category || null,
        title: draft.title,
        body: draft.body,
        conclusion: draft.conclusion,
        ai_usage: draft.ai_usage,
        attachment_type: draft.attachment_type || null,
        attachment_url: draft.attachment_url || null,
        attachments: draft.attachments || [],
        author_id: draft.author_id,
        date: new Date().toISOString()
      })
      .select()
      .single();

    if (error) throw error;

    const { error: deleteError } = await supabaseClient
      .from("team_drafts")
      .delete()
      .eq("id", id)
      .or(`author_id.eq.${session.user.id},is_shared.eq.true`);
    if (deleteError) throw deleteError;

    return { ...data, category: normalizeCategories(data.category), attachments: normalizeAttachments(data) };
  },
  async deleteDraft(id) {
    if (!supabaseClient) throw new Error("Supabase is not configured.");
    const session = await this.getSession();
    if (!session?.user?.id) throw new Error("You must be logged in.");

    const { error } = await supabaseClient
      .from("team_drafts")
      .update({ deleted_at: new Date().toISOString() })
      .eq("id", id)
      .eq("author_id", session.user.id);
    if (error) throw error;
  },
  async restoreDraft(id) {
    if (!supabaseClient) throw new Error("Supabase is not configured.");
    const { error } = await supabaseClient.from("team_drafts").update({ deleted_at: null }).eq("id", id);
    if (error) throw error;
  },
  async permanentlyDeleteDraft(id) {
    if (!supabaseClient) throw new Error("Supabase is not configured.");
    const { error } = await supabaseClient.from("team_drafts").delete().eq("id", id);
    if (error) throw error;
  },
  async signIn(email, password) {
    if (!supabaseClient) throw new Error("Supabase is not configured.");
    return supabaseClient.auth.signInWithPassword({ email, password });
  },
  async signOut() {
    if (supabaseClient) await supabaseClient.auth.signOut();
  },
  onAuthStateChange(callback) {
    if (!supabaseClient) return () => {};
    const { data } = supabaseClient.auth.onAuthStateChange(callback);
    return () => data.subscription.unsubscribe();
  },
  async getSession() {
    if (!supabaseClient) return null;
    const { data } = await supabaseClient.auth.getSession();
    return data.session;
  }
};
