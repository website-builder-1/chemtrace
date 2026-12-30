import { Helmet } from 'react-helmet-async';
import { SHARE_IMAGES, SITE_URL, type PublicPath } from '@/content/routes';

export { SITE_URL };

type Props = {
  title: string;
  description: string;
  path: string;
  keywords?: string;
  noindex?: boolean;
  jsonLd?: Record<string, unknown> | Record<string, unknown>[];
};

/** Per-page head tags. Public pages index and carry their own share image; private pages pass `noindex`. */
export function PageMeta({ title, description, path, keywords, noindex, jsonLd }: Props) {
  const url = `${SITE_URL}${path}`;
  const image = noindex ? undefined : SHARE_IMAGES[path as PublicPath];
  return (
    <Helmet>
      <title>{title}</title>
      <meta name="description" content={description} />
      {keywords && <meta name="keywords" content={keywords} />}
      <meta name="robots" content={noindex ? 'noindex, nofollow' : 'index, follow'} />
      {!noindex && <link rel="canonical" href={url} />}
      <meta property="og:title" content={title} />
      <meta property="og:description" content={description} />
      <meta property="og:url" content={url} />
      <meta name="twitter:card" content={image ? 'summary_large_image' : 'summary'} />
      <meta name="twitter:title" content={title} />
      <meta name="twitter:description" content={description} />
      {image && <meta property="og:image" content={`${SITE_URL}${image.file}`} />}
      {image && <meta property="og:image:width" content="1200" />}
      {image && <meta property="og:image:height" content="630" />}
      {image && <meta property="og:image:alt" content={image.alt} />}
      {image && <meta name="twitter:image" content={`${SITE_URL}${image.file}`} />}
      {image && <meta name="twitter:image:alt" content={image.alt} />}
      {jsonLd && <script type="application/ld+json">{JSON.stringify(jsonLd)}</script>}
    </Helmet>
  );
}
