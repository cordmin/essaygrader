"""
PDF 문서 변환 및 이미지 캐시 관리 서비스
"""

import os
import hashlib
import logging
from typing import List, Dict, Any

logger = logging.getLogger(__name__)

try:
    import fitz  # PyMuPDF
except ImportError:
    fitz = None
    logger.error("[PdfService] PyMuPDF (fitz) 모듈을 찾을 수 없습니다.")

class PdfService:
    def __init__(self, upload_dir: str):
        self.upload_dir = upload_dir
        os.makedirs(self.upload_dir, exist_ok=True)

    def process_pdf(self, file_storage) -> List[Dict[str, Any]]:
        """업로드된 PDF 파일을 페이지별 고해상도 PNG 이미지로 렌더링"""
        if fitz is None:
            raise RuntimeError("PyMuPDF 라이브러리가 설치되어 있지 않습니다.")

        pdf_bytes = file_storage.read()
        file_hash = hashlib.md5(pdf_bytes).hexdigest()[:8]
        
        doc = fitz.open(stream=pdf_bytes, filetype="pdf")
        students = []

        # 2배 확대 매트릭스로 선명한 해상도 확보
        zoom_matrix = fitz.Matrix(2.0, 2.0)

        for i, page in enumerate(doc):
            filename = f"student_{file_hash}_{i}.png"
            filepath = os.path.join(self.upload_dir, filename)

            if not os.path.exists(filepath):
                pix = page.get_pixmap(matrix=zoom_matrix)
                pix.save(filepath)

            students.append({
                "page": i + 1,
                "filename": filename,
                "url": f"/static/uploads/{filename}"
            })

        doc.close()
        logger.info(f"[PdfService] PDF 렌더링 완료: 총 {len(students)} 페이지")
        return students

    def cleanup_old_uploads(self, keep_hashes: List[str] = None):
        """오래된 임시 이미지 파일 정리 (디스크 누수 방지)"""
        try:
            if not os.path.exists(self.upload_dir):
                return
            for fname in os.listdir(self.upload_dir):
                if fname.startswith("temp_") or (keep_hashes and not any(h in fname for h in keep_hashes)):
                    fpath = os.path.join(self.upload_dir, fname)
                    if os.path.isfile(fpath):
                        try:
                            os.remove(fpath)
                        except Exception:
                            pass
        except Exception as e:
            logger.warning(f"[PdfService] 임시 파일 정리 중 예외 발생: {e}")
