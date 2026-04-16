import { useRef, useState } from 'react';

const MAX_IMAGES = 4;

function resizeImage(file) {
  return new Promise((resolve) => {
    const img = new Image();
    const objectUrl = URL.createObjectURL(file);
    img.onload = () => {
      const MAX = 512;
      const scale = Math.min(1, MAX / Math.max(img.width, img.height));
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(img.width * scale);
      canvas.height = Math.round(img.height * scale);
      canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
      const dataUrl = canvas.toDataURL('image/jpeg', 0.8);
      URL.revokeObjectURL(objectUrl);
      resolve({ base64: dataUrl.split(',')[1], preview: dataUrl });
    };
    img.src = objectUrl;
  });
}

export default function ImageUpload({ onImagesChange, savedImages = [] }) {
  const inputRef = useRef(null);
  const [images, setImages] = useState(savedImages); // [{base64, preview}]
  const [dragging, setDragging] = useState(false);

  async function handleFiles(files) {
    const remaining = MAX_IMAGES - images.length;
    const toProcess = Array.from(files).slice(0, remaining);
    const resized = await Promise.all(toProcess.map(resizeImage));
    const updated = [...images, ...resized];
    setImages(updated);
    onImagesChange(updated);
  }

  function removeImage(i) {
    const updated = images.filter((_, idx) => idx !== i);
    setImages(updated);
    onImagesChange(updated);
  }

  function onDrop(e) {
    e.preventDefault();
    setDragging(false);
    handleFiles(e.dataTransfer.files);
  }

  const canAddMore = images.length < MAX_IMAGES;

  return (
    <div className="upload-area">
      {/* Photo grid */}
      {images.length > 0 && (
        <div className="image-grid">
          {images.map((img, i) => (
            <div key={i} className="image-thumb">
              <img src={img.preview} alt={`Photo ${i + 1}`} />
              <button className="remove-btn" onClick={() => removeImage(i)} aria-label="Remove">✕</button>
              {i === 0 && <span className="primary-badge">main</span>}
            </div>
          ))}
          {canAddMore && (
            <button className="add-more-btn" onClick={() => inputRef.current.click()}>
              <span>+</span>
              <span className="add-more-label">Add photo</span>
            </button>
          )}
        </div>
      )}

      {/* Drop zone — only shown when no images yet */}
      {images.length === 0 && (
        <div
          className={`upload-zone ${dragging ? 'dragging' : ''}`}
          onClick={() => inputRef.current.click()}
          onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
          onDragLeave={() => setDragging(false)}
          onDrop={onDrop}
        >
          <div className="upload-prompt">
            <span className="upload-icon">🖼️</span>
            <p>Drop your post photos here or click to upload</p>
            <span className="upload-hint">Up to {MAX_IMAGES} photos · JPG, PNG, WEBP</span>
          </div>
        </div>
      )}

      <input
        ref={inputRef}
        type="file"
        accept="image/*"
        multiple
        style={{ display: 'none' }}
        onChange={(e) => handleFiles(e.target.files)}
      />

      {images.length > 0 && (
        <p className="upload-meta">
          {images.length} photo{images.length > 1 ? 's' : ''} · finding a song that fits the whole post
        </p>
      )}
    </div>
  );
}
