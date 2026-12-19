/** Match only reserved content addresses at their canonical library root.
 * User-created folders and ordinary GLBs remain editable. Comparisons ignore
 * case to prevent aliases on case-insensitive volumes. */
function mediaDigest(relative) {
  return /^(?:assets\/models\/([a-f0-9]{64})\.glb|assets\/render-sequences\/([a-f0-9]{64})\.png)$/i
    .exec(relative)?.slice(1).find(Boolean)?.toLowerCase()
}

/** Protect both generations of generated project media. */
function managedMedia(relative) {
  return !!mediaDigest(relative) ||
    /^(?:assets\/(?:audio|fonts|images|models|other|textures|videos)|(?:assets\/scenes\/3d|scenes)\/[a-f0-9]{24}\/(?:models|textures|images))\/[^/]*-[a-f0-9]{16}\.[a-z0-9]{1,8}$/i.test(relative)
}

module.exports = { managedMedia, mediaDigest }
