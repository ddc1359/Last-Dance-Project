// 장소 사진은 프록시 서버를 거쳐 받는다 (Google API 키가 브라우저에 노출되지 않음).
import { getPlacePhotoUrl } from "./proxyApi";

export async function getPlacePhoto(placeName) {
  return getPlacePhotoUrl(placeName);
}
