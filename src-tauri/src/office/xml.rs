//! OOXML parts are small, bounded trees. No DTD resolution, processing
//! instructions or expansion of user-defined entities.
use anyhow::{bail, ensure, Context, Result};
use quick_xml::{events::Event, Reader};

#[derive(Debug, Default)]
pub(super) struct Node {
    pub name: String,
    attrs: Vec<(String, String)>,
    pub children: Vec<Node>,
    pub text: String,
}

impl Node {
    pub fn attr(&self, name: &str) -> Option<&str> {
        self.attrs
            .iter()
            .find(|(k, _)| k == name)
            .or_else(|| {
                self.attrs
                    .iter()
                    .find(|(k, _)| k.rsplit_once(':').is_some_and(|(_, local)| local == name))
            })
            .map(|(_, v)| v.as_str())
    }

    // Slide and sheet entries may also have an unqualified numeric id.
    pub fn link(&self) -> Option<&str> {
        self.attrs
            .iter()
            .find(|(k, _)| k.ends_with(":id"))
            .map(|(_, v)| v.as_str())
    }

    pub fn child(&self, name: &str) -> Option<&Node> {
        self.children.iter().find(|node| node.name == name)
    }

    pub fn path(&self, path: &[&str]) -> Option<&Node> {
        path.iter().try_fold(self, |node, name| node.child(name))
    }

    // In Word a present on/off property defaults to enabled unless w:val disables it.
    pub fn word_flag(&self, path: &[&str]) -> bool {
        self.path(path)
            .is_some_and(|property| !matches!(property.attr("val"), Some("0" | "false" | "off")))
    }

    pub fn each<'a>(&'a self, name: &'a str) -> impl Iterator<Item = &'a Node> {
        self.children.iter().filter(move |node| node.name == name)
    }

    pub fn find(&self, name: &str) -> Option<&Node> {
        if self.name == name {
            Some(self)
        } else {
            self.children.iter().find_map(|node| node.find(name))
        }
    }

    pub fn plain(&self) -> String {
        self.paragraph(false)
    }

    pub fn paragraph(&self, poster: bool) -> String {
        fn append(node: &Node, out: &mut String, poster: bool) {
            match node.name.as_str() {
                "t" => out.push_str(&node.text),
                "tab" => out.push('\t'),
                "br" | "cr" => out.push('\n'),
                // Ignore phonetic guides, tracked deletions and optional fallbacks.
                "rPh" | "del" | "Fallback" => {}
                "moveFrom" | "object" if poster => {}
                "r" if node.word_flag(&["rPr", "vanish"]) => {}
                _ => {
                    for child in &node.children {
                        append(child, out, poster)
                    }
                }
            }
        }
        let mut out = String::new();
        append(self, &mut out, poster);
        out
    }
}

pub(super) fn parse(data: &[u8]) -> Result<Node> {
    let source = std::str::from_utf8(data)?.trim_start_matches('\u{feff}');
    let mut reader = Reader::from_str(source);
    reader.config_mut().expand_empty_elements = true;
    let mut stack = vec![Node::default()];
    let mut count = 0;
    loop {
        let current = stack.last_mut().context("unexpected end")?;
        match reader.read_event()? {
            Event::Start(elem) => {
                count += 1;
                ensure!(count <= 128_000 && stack.len() <= 64, "xml complexity");
                let name = elem.local_name().as_ref().to_owned();
                ensure!(name.len() <= 256, "long name");
                let mut attrs = Vec::new();
                for a in elem.attributes() {
                    let a = a?;
                    ensure!(
                        attrs.len() < 64 && a.key.0.len() <= 256 && a.value.len() <= 16384,
                        "attributes"
                    );
                    attrs.push((
                        a.key.0.to_owned(),
                        a.normalized_value(Default::default())?.into_owned(),
                    ));
                }
                stack.push(Node {
                    name,
                    attrs,
                    ..Node::default()
                });
            }
            Event::End(_) => {
                let elem = stack.pop().context("empty")?;
                stack
                    .last_mut()
                    .context("unbalanced xml")?
                    .children
                    .push(elem);
            }
            Event::Text(text) => current.text.push_str(&text),
            Event::CData(text) => current.text.push_str(&text),
            Event::GeneralRef(entity) => {
                if let Some(ch) = entity.resolve_char_ref()? {
                    current.text.push(ch);
                } else {
                    current.text.push_str(
                        quick_xml::escape::resolve_xml_entity(&entity).context("unknown entity")?,
                    );
                }
            }
            Event::Comment(_) | Event::Decl(_) => (),
            Event::Eof => break,
            _ => bail!("unexpected markup"),
        }
    }
    let mut root = stack.pop().context("empty xml")?;
    ensure!(
        stack.is_empty() && root.children.len() == 1 && root.text.trim().is_empty(),
        "invalid xml root"
    );
    Ok(root.children.remove(0))
}
