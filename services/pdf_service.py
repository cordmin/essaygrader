"""
답안지 PDF 보관, 화면용 그림 만들기, 문항 영역 잘라 내기 서비스
"""

import hashlib
import io
import logging
import os
import re
import threading
from typing import Any, Dict, Iterable, List, Optional

import PIL.Image
import pypdfium2 as pdfium

logger = logging.getLogger(__name__)

PAGE_SCALE = 2.0            # 화면용 그림 배율(144dpi). 저장된 채점 영역 좌표가 이 크기 기준이라 바꾸면 안 된다.
SHARP_SCALE = 300 / 72      # AI에 보낼 때 다시 그리는 배율(300dpi, 스캔 원본 손글씨 선명도)
SHARP_MAX_SIDE = 6000       # 쪽 크기가 이상하게 큰 PDF에서 메모리가 터지는 것을 막는 한도(픽셀)

# 이 프로그램이 만드는 파일 이름만 허용한다(예전 판은 32자리였다). 열어 본 작업 파일 속 이름으로 다른 곳에 쓰는 일을 막는다.
SAFE_NAME = re.compile(r'(student_[0-9a-f]{8}([0-9a-f]{24})?(_\d{1,4}\.png|\.pdf)|crop_[0-9a-f]{16}\.png)')

_pdfium_lock = threading.Lock()   # PDF 그리는 부품은 한 번에 하나씩만 써야 한다


class PdfService:
    def __init__(self, upload_dir: str):
        self.upload_dir = upload_dir
        os.makedirs(self.upload_dir, exist_ok=True)

    def path(self, name: str) -> str:
        if not SAFE_NAME.fullmatch(name or ''):
            raise ValueError(f"잘못된 답안지 이름: {name}")
        return os.path.join(self.upload_dir, name)

    def process_pdf(self, pdf_bytes: bytes) -> List[Dict[str, Any]]:
        """PDF를 보관하고 쪽마다 화면용 그림을 만든다"""
        file_hash = hashlib.md5(pdf_bytes).hexdigest()[:8]
        students = []
        with _pdfium_lock:
            doc = pdfium.PdfDocument(pdf_bytes)
            for i, page in enumerate(doc):
                filename = f"student_{file_hash}_{i}.png"
                if not os.path.exists(self.path(filename)):
                    page.render(scale=PAGE_SCALE).to_pil().save(self.path(filename))
                students.append({"id": i + 1, "filename": filename})
            doc.close()

        with open(self.path(f"student_{file_hash}.pdf"), 'wb') as f:
            f.write(pdf_bytes)
        logger.info(f"[PdfService] PDF 읽기 완료: 총 {len(students)} 쪽")
        return students

    def pdf_name(self, filename: str) -> Optional[str]:
        """이 쪽이 들어 있는 PDF 이름 (예전 판에서 만든 답안지는 PDF가 없다)"""
        name = re.sub(r'_\d+\.png$', '.pdf', filename)
        return name if os.path.exists(self.path(name)) else None

    def _sharp_page(self, filename: str) -> Optional[PIL.Image.Image]:
        pdf = self.pdf_name(filename)
        if not pdf:
            return None
        with _pdfium_lock:
            doc = pdfium.PdfDocument(self.path(pdf))
            page = doc[int(re.search(r'_(\d+)\.png$', filename).group(1))]
            scale = min(SHARP_SCALE, SHARP_MAX_SIDE / max(page.get_size()))
            image = page.render(scale=scale).to_pil().convert('RGB')
            doc.close()
        return image

    def crops(self, filename: str, boxes: List[Dict[str, float]], sharp: bool = True) -> List[PIL.Image.Image]:
        """답안지 한 쪽에서 문항 영역들을 잘라 낸다. sharp면 보관한 PDF에서 300dpi로 다시 그려 자른다."""
        with PIL.Image.open(self.path(filename)) as png:
            base_width = png.width
            page = self._sharp_page(filename) if sharp else None
            if page is None:
                page = png.convert('RGB')

        k = page.width / base_width

        def area(box):
            left, top = max(0, round(box['x'] * k)), max(0, round(box['y'] * k))
            return (left, top, min(page.width, max(left + 1, round((box['x'] + box['width']) * k))),
                    min(page.height, max(top + 1, round((box['y'] + box['height']) * k))))

        return [page.crop(area(box)) for box in boxes]

    def save_crop(self, data: bytes) -> str:
        """예전 판 결과 파일에 글자로 박혀 있던 답안 그림을 파일로 꺼내 둔다"""
        with PIL.Image.open(io.BytesIO(data)) as img:   # 그림이 아니면 여기서 오류가 난다
            name = f"crop_{hashlib.md5(data).hexdigest()[:16]}.png"
            if not os.path.exists(self.path(name)):
                img.save(self.path(name), 'PNG')
        return name

    def clear(self, keep: Iterable[str] = ()) -> None:
        """보관 중인 답안지를 지운다 (keep에 적힌 것만 남김). 학생 자료가 컴퓨터에 쌓이지 않게 한다."""
        for name in os.listdir(self.upload_dir):
            if name not in keep and (SAFE_NAME.fullmatch(name) or name.startswith('temp_')):
                os.remove(os.path.join(self.upload_dir, name))
