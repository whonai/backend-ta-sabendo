export async function uploadFlyerBufferToCloudinary(
    buffer: Buffer,
    mimeType = 'image/webp'
  ): Promise<string> {
    const cloudName =
      process.env.CLOUDINARY_CLOUD_NAME ||
      process.env.VITE_CLOUDINARY_CLOUD_NAME ||
      'dna9xze0';
    const uploadPreset =
      process.env.CLOUDINARY_UPLOAD_PRESET ||
      process.env.VITE_CLOUDINARY_UPLOAD_PRESET ||
      'giro_flyers';
  
    const ext = mimeType.includes('png')
      ? 'png'
      : mimeType.includes('jpeg') || mimeType.includes('jpg')
        ? 'jpg'
        : 'webp';
  
    const form = new FormData();
    const blob = new Blob([new Uint8Array(buffer)], { type: mimeType });
    form.append('file', blob, `ig-flyer.${ext}`);
    form.append('upload_preset', uploadPreset);
  
    const endpoint = ['https:/', 'api' + '.cloudinary.com', 'v1_1', cloudName, 'image', 'upload'].join('/');
    const res = await fetch(endpoint, { method: 'POST', body: form });
    if (!res.ok) {
      throw new Error(`Cloudinary upload HTTP ${res.status}`);
    }
  
    const data = (await res.json()) as { secure_url?: string };
    if (!data.secure_url) {
      throw new Error('Cloudinary não retornou secure_url');
    }
  
    return data.secure_url.replace('/upload/', '/upload/f_auto,q_auto/');
  }
  