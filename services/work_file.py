"""
작업 파일(.json) 저장·열기. 답안지 PDF까지 한 파일에 담아 다른 컴퓨터에서도 그대로 열린다.
"""

import base64
import os
import re
from typing import Any, Dict, List, Set

from services.pdf_service import PdfService

DATA_URL = re.compile(r'data:image/[a-z]+;base64,')


def absorb_images(students: List[Dict[str, Any]], pdf: PdfService) -> bool:
    """예전 판 결과에 박혀 있던 답안 그림을 파일로 꺼낸다 (자동 저장이 무거워지는 원인). 바뀌었으면 True."""
    changed = False
    for st in students:
        for result in (st.get('results') or {}).values():
            image = result.get('cropped_image') or ''
            if DATA_URL.match(image):
                name = pdf.save_crop(base64.b64decode(image.split(',', 1)[1]))
                result['cropped_image'] = f'/uploads/{name}'
                changed = True
    return changed


def used_files(students: List[Dict[str, Any]], pdf: PdfService) -> Set[str]:
    """학생들이 쓰는 답안지 파일 이름 (PDF, 쪽 그림, 예전 판에서 꺼낸 답안 그림)"""
    names = set()
    for st in students:
        names |= {st['filename'], pdf.pdf_name(st['filename']) or st['filename']}
        for result in (st.get('results') or {}).values():
            image = result.get('cropped_image') or ''
            if image.startswith('/uploads/'):
                names.add(image.rsplit('/', 1)[1])
    return names


def pack(work: Dict[str, Any], pdf: PdfService) -> Dict[str, Any]:
    """작업 내용에 답안지 PDF(없으면 쪽 그림)를 붙인다"""
    files = {}
    for name in sorted(used_files(work.get('채점결과') or [], pdf)):
        if name.startswith('student_') and name.endswith('.png') and pdf.pdf_name(name):
            continue   # PDF에서 다시 만들 수 있다
        if os.path.exists(pdf.path(name)):
            with open(pdf.path(name), 'rb') as f:
                files[name] = base64.b64encode(f.read()).decode()
    return {**work, '첨부': files}


def unpack(data: Any, pdf: PdfService) -> Dict[str, Any]:
    """작업 파일, 예전 채점기준 파일, 예전 채점결과 파일을 모두 읽어 같은 모양으로 돌려준다"""
    if isinstance(data, list):   # 예전 파일: 학생 목록이거나 문항 목록
        is_students = bool(data) and 'filename' in data[0]
        data = {'채점결과': data} if is_students else {'문항데이터': data}
    if not isinstance(data, dict) or not any(k in data for k in ('채점결과', '문항데이터', 'qData')):
        raise ValueError("이 프로그램에서 저장한 파일이 아닙니다.")

    work = {k: v for k, v in data.items() if k != '첨부'}
    for name, content in (data.get('첨부') or {}).items():
        raw = base64.b64decode(content)
        path = pdf.path(name)
        if name.endswith('.pdf'):
            pdf.process_pdf(raw)
        elif not os.path.exists(path):
            with open(path, 'wb') as f:
                f.write(raw)

    students = work.get('채점결과') or []
    for st in students:
        pdf.path(st.get('filename'))   # 이름이 이상하면 여기서 멈춘다
    absorb_images(students, pdf)
    if students:
        pdf.clear(keep=used_files(students, pdf))
    return work
