function decodeString (
  bytes,
  encoding
) {
  try {
    if (encoding === 0) {
      return new TextDecoder(
        'iso-8859-1'
      ).decode(
        bytes
      )
    }

    if (encoding === 1) {
      if (
        bytes[0] === 0xfe &&
          bytes[1] === 0xff
      ) {
        return new TextDecoder(
          'utf-16be'
        ).decode(
          bytes.subarray(
            2
          )
        )
      }

      return new TextDecoder(
        'utf-16le'
      ).decode(
        bytes.subarray(
          2
        )
      )
    }

    if (encoding === 2) {
      return new TextDecoder(
        'utf-16be'
      ).decode(
        bytes
      )
    }

    return new TextDecoder(
      'utf-8'
    ).decode(
      bytes
    )
  } catch {
    return null
  }
}

function trimNulls (
  value
) {
  if (typeof value !== 'string') {
    return undefined
  }

  let valueWithoutNulls = value

  while (
    valueWithoutNulls.endsWith(
      '\u0000'
    )
  ) {
    valueWithoutNulls = valueWithoutNulls.slice(
      0,
      -1
    )
  }

  const valueTrimmed = valueWithoutNulls.trim()

  return (
    valueTrimmed ||
      undefined
  )
}

function readFrameText (
  bytes
) {
  if (!bytes.length) {
    return undefined
  }

  const encoding = bytes[0]

  return trimNulls(
    decodeString(
      bytes.subarray(
        1
      ),
      encoding
    )
  )
}

function readPicture (
  bytes
) {
  if (!bytes.length) {
    return undefined
  }

  const encoding = bytes[0]

  let offset = 1

  let mimeEnd = offset

  while (
    mimeEnd < bytes.length &&
      bytes[mimeEnd] !== 0
  ) {
    mimeEnd++
  }

  const format = (
    decodeString(
      bytes.subarray(
        offset,
        mimeEnd
      ),
      0
    ) ||
      'image/jpeg'
  )

  offset = mimeEnd + 1

  offset += 1

  if (
    encoding === 1 ||
      encoding === 2
  ) {
    while (
      offset + 1 < bytes.length &&
        !(
          bytes[offset] === 0 &&
            bytes[offset + 1] === 0
        )
    ) {
      offset += 2
    }

    offset += 2
  } else {
    while (
      offset < bytes.length &&
        bytes[offset] !== 0
    ) {
      offset++
    }

    offset += 1
  }

  if (offset >= bytes.length) {
    return undefined
  }

  return {
    format,
    data: bytes.subarray(
      offset
    )
  }
}

function readSyncSafeInteger (
  view,
  offset
) {
  return (
    ((view.getUint8(
      offset
    ) & 0x7f) << 21) |
    ((view.getUint8(
      offset + 1
    ) & 0x7f) << 14) |
    ((view.getUint8(
      offset + 2
    ) & 0x7f) << 7) |
    (view.getUint8(
      offset + 3
    ) & 0x7f)
  )
}

function readId3v2 (
  buffer
) {
  if (buffer.byteLength < 10) {
    return null
  }

  const view = new DataView(
    buffer
  )

  const isId3 = (
    view.getUint8(
      0
    ) === 0x49 &&
      view.getUint8(
        1
      ) === 0x44 &&
      view.getUint8(
        2
      ) === 0x33
  )

  if (!isId3) {
    return null
  }

  const version = view.getUint8(
    3
  )

  const flags = view.getUint8(
    5
  )

  const framesSize = readSyncSafeInteger(
    view,
    6
  )

  const decoder = new TextDecoder(
    'iso-8859-1'
  )

  const tags = {}

  let offset = 10

  if (flags & 0x40) {
    const extendedHeaderSize = readSyncSafeInteger(
      view,
      offset
    )

    offset += (
      extendedHeaderSize +
        4
    )
  }

  const framesEnd = Math.min(
    10 + framesSize,
    buffer.byteLength
  )

  while (
    offset + 10 <=
      framesEnd
  ) {
    const frameId = decoder.decode(
      new Uint8Array(
        buffer,
        offset,
        4
      )
    )

    if (!/^[A-Z0-9]{4}$/.test(
      frameId
    )) {
      break
    }

    const frameSize = (
      version === 4
        ? readSyncSafeInteger(
          view,
          offset + 4
        )
        : view.getUint32(
          offset + 4
        )
    )

    if (frameSize <= 0) {
      break
    }

    const dataStart = offset + 10

    const dataEnd = Math.min(
      dataStart + frameSize,
      framesEnd
    )

    const data = new Uint8Array(
      buffer,
      dataStart,
      dataEnd - dataStart
    )

    if (frameId === 'TIT2') {
      tags.title = readFrameText(
        data
      )
    } else if (frameId === 'TPE1') {
      tags.artist = readFrameText(
        data
      )
    } else if (frameId === 'TALB') {
      tags.album = readFrameText(
        data
      )
    } else if (frameId === 'APIC') {
      tags.picture = readPicture(
        data
      )
    }

    offset = dataEnd
  }

  return tags
}

function readId3v1 (
  buffer
) {
  if (buffer.byteLength < 128) {
    return null
  }

  const view = new DataView(
    buffer
  )

  const offset = (
    buffer.byteLength -
      128
  )

  if (view.getUint8(
    offset
  ) !== 0x54) {
    return null
  }

  if (view.getUint8(
    offset + 1
  ) !== 0x41) {
    return null
  }

  if (view.getUint8(
    offset + 2
  ) !== 0x47) {
    return null
  }

  const decoder = new TextDecoder(
    'iso-8859-1'
  )

  function readField (
    start,
    length
  ) {
    return trimNulls(
      decoder.decode(
        new Uint8Array(
          buffer,
          offset + start,
          length
        )
      )
    )
  }

  return {
    title: readField(
      3,
      30
    ),
    artist: readField(
      33,
      30
    ),
    album: readField(
      63,
      30
    )
  }
}

function getFileNameTitle (
  fileName
) {
  if (!fileName) {
    return 'Untitled'
  }

  return fileName
    .replace(
      /\.[a-z0-9]+$/i,
      ''
    )
    .trim()
}

export async function parseAudioFile (
  file,
  fileName
) {
  const buffer =
    await file.arrayBuffer()

  let tags = null

  try {
    tags = readId3v2(
      buffer
    )
  } catch {
    // The ID3v2 tag is malformed
  }

  if (!tags) {
    try {
      tags = readId3v1(
        buffer
      )
    } catch {
      // The ID3v1 tag is malformed
    }
  }

  const common = {
    title: (
      tags?.title ||
        getFileNameTitle(
          fileName ||
            file.name
        )
    ),
    artist: tags?.artist,
    album: tags?.album
  }

  if (tags?.picture?.data?.length) {
    common.picture = [
      {
        format: tags.picture.format,
        data: tags.picture.data
      }
    ]
  }

  return {
    common,
    format: {
      duration: 0,
      bitrate: 0
    }
  }
}
